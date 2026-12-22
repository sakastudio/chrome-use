import './test-i18n.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { t } from './i18n.js'
import {
  MIN_CLI_VERSION, compareVersions, parseCliStatus, cliSwitchPending, versionNotices,
} from './version-notice.js'
import { FORK_GUIDE_URL } from './fork-policy.js'
import { renderVersionNotices } from './version-banner.js'

const cli = (fields = {}) => parseCliStatus({ version: MIN_CLI_VERSION, latest: MIN_CLI_VERSION, onDisk: MIN_CLI_VERSION, autoUpgrade: true, selfUpgrade: 'ready', lastAutoUpgrade: null, ...fields })
const bump = (v, n = 1) => v.replace(/\d+$/, p => String(Number(p) + n))
const ids = notices => notices.map(n => n.id)

test('versions compare numerically, a release outranks its pre-release, junk is not a version', () => {
  assert.equal(compareVersions('1.5.10', '1.5.9'), 1)
  assert.equal(compareVersions('v1.5.9', '1.5.9'), 0)
  assert.equal(compareVersions('1.5.9-rc.1', '1.5.9'), -1)
  assert.equal(compareVersions('1.5', '1.5.0'), null)
  assert.equal(compareVersions(null, '1.5.0'), null)
})

test('a cli record is validated field by field', () => {
  assert.equal(parseCliStatus(null), null)
  assert.equal(parseCliStatus({ version: 'x' }), null)
  const parsed = parseCliStatus({ version: '1.5.1', latest: 'junk', onDisk: '1.5.2', selfUpgrade: 'weird', lastAutoUpgrade: { at: 5, ok: false, error: 'boom' } })
  assert.deepEqual(parsed, { version: '1.5.1', latest: null, onDisk: '1.5.2', autoUpgrade: false, selfUpgrade: 'disabled', lastAutoUpgrade: { at: 5, ok: false, error: 'boom' } })
  assert.equal(cliSwitchPending(parsed), true)
})

test('nothing to say for a current CLI and no pending update', () => {
  assert.deepEqual(versionNotices({ cli: cli(), update: { pending: false } }), [])
  assert.deepEqual(versionNotices({}), [])
})

test('legacy and incompatible hosts point only to the fork guide', () => {
  const [legacy] = versionNotices({ legacyCli: true });
  assert.equal(legacy.command, FORK_GUIDE_URL);
  const [old] = versionNotices({ cli: cli({ version: '1.0.0', onDisk: '1.0.0' }) });
  assert.equal(old.command, FORK_GUIDE_URL);
  assert.deepEqual(old.args, ['1.0.0']);
  assert.equal(old.action, undefined);
  assert.deepEqual(versionNotices({ legacyCli: true, cli: cli() }), []);
});

test('only a manually replaced binary makes the current host switch notice appear', () => {
  const latest = bump(MIN_CLI_VERSION);
  assert.deepEqual(ids(versionNotices({ cli: cli({ onDisk: latest }) })), ['cli-switch']);
  assert.deepEqual(versionNotices({
    cli: cli({ latest, lastAutoUpgrade: { at: 1, ok: false, error: 'untrusted text' } }),
    cliUpgrade: { state: 'failed', command: 'a command supplied by an old host' },
    update: { pending: true, canApplyNow: true },
  }), []);
});

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.textContent = ''; this.hidden = false; this.disabled = false }
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  addEventListener(type, fn) { this.listeners[type] = fn }
}
const document = { createElement: tag => new Node(tag) }

test('the rendered compatibility banner offers only the fork guide', () => {
  const container = new Node('div');
  renderVersionNotices(container, versionNotices({ legacyCli: true }), { document, t });
  assert.equal(container.hidden, false);
  const [banner] = container.children;
  assert.equal(banner.children.find(node => node.tag === 'code').textContent, FORK_GUIDE_URL);
  assert.equal(banner.children.some(node => node.tag === 'button'), false);
  renderVersionNotices(container, [], { document, t });
  assert.equal(container.hidden, true);
});
