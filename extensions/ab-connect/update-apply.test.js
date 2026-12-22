// fork: 拡張は自分を更新しない。updateApplyPlan は「relay が空いているか」の判定として
// CLI のつなぎ直しに使い続けるので、その規則の試験は上流のまま残す。後半は実際の
// background.js で、更新の確認・適用の経路が無いことと、タブの所有権の扱いを試す。
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

import {
  UPDATE_HANDOFF_KEY,
  UPDATE_HANDOFF_MAX_AGE_MS,
  UPDATE_IDLE_GRACE_MS,
  canApplyUpdateNow,
  keepsOwnershipAcrossUpdate,
  updateApplyPlan,
} from './update-check.js'

const GRACE = UPDATE_IDLE_GRACE_MS

test('the grace is short but not instant', () => {
  assert.ok(GRACE >= 30_000 && GRACE <= 120_000, `${GRACE}`)
})

test('an idle attached tab no longer holds an update back for good', () => {
  const now = 1_000_000
  const tabs = new Map([[7, { attached: true, inflight: 0, lastActivity: now - GRACE - 1 }]])
  assert.equal(canApplyUpdateNow(tabs.entries()), false, 'the old rule never let it through')
  const plan = updateApplyPlan(tabs.entries(), { now, lastActivityAt: now - GRACE - 5 })
  assert.equal(plan.apply, true)
  assert.equal(plan.reason, 'idle')
  assert.equal(plan.attachedTabs, 1)
})

test('recent activity makes it wait, and says how long', () => {
  const now = 1_000_000
  const tabs = new Map([[7, { attached: true, inflight: 0, lastActivity: now - 50_000 }]])
  const plan = updateApplyPlan(tabs.entries(), { now, lastActivityAt: now - 10_000 })
  assert.equal(plan.apply, false)
  assert.equal(plan.reason, 'recent_activity')
  assert.equal(plan.idleForMs, 10_000)
  assert.equal(plan.appliesInMs, GRACE - 10_000)
  // A tab's own activity counts as well as the host's.
  const tab = new Map([[7, { attached: true, inflight: 0, lastActivity: now - 1_000 }]])
  assert.equal(updateApplyPlan(tab.entries(), { now, lastActivityAt: 0 }).idleForMs, 1_000)
})

test('nothing is ever applied under a command, however long it has been quiet', () => {
  const now = 1_000_000
  const old = now - 10 * GRACE
  for (const [entries, opts] of [
    [[[7, { attached: true, inflight: 1, lastActivity: old }]], {}],
    [[[7, { attached: false, inflight: 1, lastActivity: old }]], {}],
    [[[7, { attached: false, inflight: 0, reattaching: Promise.resolve() }]], {}],
    [[], { commandsInFlight: 1 }],
  ]) {
    const plan = updateApplyPlan(new Map(entries).entries(), { now, lastActivityAt: old, ...opts })
    assert.equal(plan.apply, false, JSON.stringify(entries))
    assert.equal(plan.reason, 'command_in_flight')
    assert.equal(plan.appliesInMs, null)
    assert.ok(plan.commandsInFlight >= 1)
  }
  // A tab command inside a host command is one command, not two.
  const one = updateApplyPlan(new Map([[7, { attached: true, inflight: 1 }]]).entries(),
    { now, lastActivityAt: old, commandsInFlight: 1 })
  assert.equal(one.commandsInFlight, 1)
})

test('with nothing attached it applies at once, as before', () => {
  const now = 1_000_000
  for (const entries of [[], [[7, { attached: false, inflight: 0 }]]]) {
    const plan = updateApplyPlan(new Map(entries).entries(), { now, lastActivityAt: now })
    assert.equal(plan.apply, true)
    assert.equal(plan.reason, 'nothing_attached')
  }
})

test('only a fresh handoff from our own update keeps the created tabs owned', () => {
  const now = 5_000_000
  assert.equal(keepsOwnershipAcrossUpdate('update', { at: now - 2_000 }, now), true)
  assert.equal(keepsOwnershipAcrossUpdate('update', { at: now - UPDATE_HANDOFF_MAX_AGE_MS - 1 }, now), false)
  assert.equal(keepsOwnershipAcrossUpdate('update', null, now), false, 'Chrome applied it itself')
  assert.equal(keepsOwnershipAcrossUpdate('install', { at: now }, now), false)
  assert.equal(keepsOwnershipAcrossUpdate('update', { at: 'x' }, now), false)
  assert.equal(keepsOwnershipAcrossUpdate('update', { at: now + 10 * 60_000 }, now), false)
})

// ---- the real handlers ------------------------------------------------------

const SOURCE = readFileSync(new URL('./background.js', import.meta.url), 'utf8')

function slice(start, end) {
  const from = SOURCE.indexOf(start)
  assert.ok(from >= 0, `background.js has ${start}`)
  const to = SOURCE.indexOf(end, from)
  assert.ok(to > from, `background.js has ${end} after ${start}`)
  return SOURCE.slice(from, to)
}

const flush = async () => { for (let i = 0; i < 100; i++) await Promise.resolve() }

// A worker at time T0 with the given tab entries, a fake clock and timers, and
// a fake chrome that records every call that could disturb the user.
function worker({ tabs = [], storage = {} } = {}) {
  const T0 = 10_000_000
  const clock = { now: T0 }
  const timers = []
  const calls = { reload: 0, updateChecks: 0, detach: [], disturbing: [], storageSet: [], posted: [] }
  const store = { ...storage }
  const recordDisturbing = (name) => (...args) => {
    calls.disturbing.push([name, ...args])
    return Promise.resolve({})
  }
  const context = {
    console,
    Promise,
    Map,
    Set,
    Math,
    Number,
    JSON,
    Date: { now: () => clock.now },
    setTimeout: (fn, ms) => {
      const t = { at: clock.now + (ms || 0), fn }
      timers.push(t)
      return t
    },
    clearTimeout: (t) => {
      const i = timers.indexOf(t)
      if (i >= 0) timers.splice(i, 1)
    },
    tabs: new Map(tabs),
    childSessionToTab: new Map(),
    ownedTabs: new Set(),
    port: {},
    withRelayTimeout: (p) => p,
    postToHost: (msg) => calls.posted.push(msg),
    scheduleKeepalivePing() {},
    switchToNewCliWhenIdle() {},
    reannounceAttachedTabs: async () => {},
    reattachOwnedTabs: async () => {},
    syncRelayTargets() {},
    reconcileAttachedTabEntries: async () => ({ live: [], removed: [] }),
    isMissingTabError: () => false,
    removedTabs: new Set(),
    detachTab() {},
    unmarkOwned() {},
    loadOwnedTabs: async () => {},
    keepsOwnershipAcrossUpdate,
    updateApplyPlan,
    UPDATE_HANDOFF_KEY,
    // Set per test: what the worker does with a forwarded command.
    handleForwardCdpCommand: async () => ({}),
    chrome: {
      runtime: {
        reload: () => { calls.reload++ },
        requestUpdateCheck: () => { calls.updateChecks++; return Promise.resolve({ status: 'update_available', version: '9.9.9' }) },
        onStartup: { addListener() {} },
        getManifest: () => ({ version: '0.5.35' }),
      },
      debugger: {
        detach: async ({ tabId }) => { calls.detach.push(tabId) },
        attach: recordDisturbing('debugger.attach'),
      },
      storage: {
        local: {
          set: async (obj) => {
            calls.storageSet.push(obj)
            Object.assign(store, obj)
          },
          get: async (key) => ({ [key]: store[key] }),
          remove: async (key) => { delete store[key] },
        },
      },
      // Anything here would activate, focus or move a tab or window.
      tabs: {
        update: recordDisturbing('tabs.update'),
        highlight: recordDisturbing('tabs.highlight'),
        move: recordDisturbing('tabs.move'),
        remove: recordDisturbing('tabs.remove'),
      },
      windows: { update: recordDisturbing('windows.update') },
    },
  }
  vm.createContext(context)
  for (const [start, end] of [
    ['async function onHostMessage(', '// ---- CDP command dispatch'],
    ['async function settleOwnershipAfterInstall(', '// ---- self-update'],
    ['// When the running version was installed or updated to', '// Drop every entry whose tab Chrome confirms gone'],
  ]) vm.runInContext(slice(start, end), context)
  const read = (expr) => vm.runInContext(expr, context)
  return {
    context,
    calls,
    store,
    read,
    T0,
    async advance(ms) {
      clock.now += ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const due = timers[0]
        if (!due || due.at > clock.now) break
        timers.shift()
        due.fn()
        await flush()
      }
      await flush()
    },
    command(method = 'Runtime.evaluate') {
      return context.onHostMessage({
        id: 1,
        method: 'forwardCDPCommand',
        params: { method, sessionId: 'cb-tab-7' },
      })
    },
    state: () => read('updateStateSnapshot()'),
  }
}

const idleTab = (lastActivity) => [7, {
  sessionId: 'cb-tab-7', targetId: 'T7', attached: true, inflight: 0, lastActivity, replay: new Map(),
}]

test('the worker never asks the store for an update, listens for one, or reloads itself', async () => {
  assert.doesNotMatch(SOURCE, /requestUpdateCheck|onUpdateAvailable|runtime\.reload|applyUpdate/)
  const w = worker({ tabs: [idleTab(0)] })
  await w.command()
  await w.advance(10 * GRACE)
  assert.equal(w.calls.updateChecks, 0)
  assert.equal(w.calls.reload, 0)
  assert.deepEqual(w.calls.detach, [], 'an idle tab is not released for an update')
  assert.deepEqual(w.calls.disturbing, [])
})

test('the state reports that no update waits and none was looked for, however long the relay is idle', async () => {
  const w = worker({ tabs: [idleTab(0)] })
  await w.advance(10 * GRACE)
  const s = w.state()
  assert.equal(s.pending, false)
  assert.equal(s.lastCheck, null)
  assert.equal(s.appliesInMs, null)
  assert.equal(s.attachedTabs, 1)
})

test('the state says when the running version arrived, and from which', async () => {
  const w = worker({ storage: { ab_installed: { version: '0.5.35', at: 10_000_000 - 3_600_000, reason: 'update', previousVersion: '0.5.34' } } })
  await w.advance(0)
  const s = w.state()
  assert.equal(s.installed.version, '0.5.35')
  assert.equal(s.installed.previousVersion, '0.5.34')
  assert.equal(s.installed.ageMs, 3_600_000)
  // A record left by another version says nothing about this one.
  const old = worker({ storage: { ab_installed: { version: '0.5.34', at: 1, reason: 'update' } } })
  await old.advance(0)
  assert.equal(old.state().installed, null)
})

test('after our own update the created tabs stay owned; otherwise they are purged', async () => {
  for (const [label, handoff, kept] of [
    ['own update', { at: 10_000_000 - 3_000 }, true],
    ['Chrome applied it', undefined, false],
    ['stale handoff', { at: 10_000_000 - UPDATE_HANDOFF_MAX_AGE_MS - 1 }, false],
  ]) {
    const w = worker({ storage: { ab_owned_tabs: [7, 8], [UPDATE_HANDOFF_KEY]: handoff } })
    w.context.ownedTabs.add(7)
    w.context.ownedTabs.add(8)
    await w.context.settleOwnershipAfterInstall('update')
    await flush()
    assert.equal(w.context.ownedTabs.size, kept ? 2 : 0, label)
    assert.equal(w.store.ab_owned_tabs !== undefined, kept, label)
    assert.equal(w.store[UPDATE_HANDOFF_KEY], undefined, `${label}: the note is used once`)
  }
  const w = worker({ storage: { ab_owned_tabs: [7], [UPDATE_HANDOFF_KEY]: { at: 10_000_000 } } })
  w.context.ownedTabs.add(7)
  await w.context.settleOwnershipAfterInstall('install')
  assert.equal(w.context.ownedTabs.size, 0, 'a fresh install starts clean')
})
