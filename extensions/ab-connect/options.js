// Options page for chrome-use.
// Settings live in chrome.storage.sync; the service worker reads them to decide
// whether to fire connection notifications and whether to draw the agent cursor.
// Opens standalone (file://) too, with a friendly demo state, so the design is
// viewable without the extension context.

import { t, i18nReady, applyI18n } from './i18n.js'
import { SITE_ACCESS } from './site-access.js'
import { MUTE_TASK_TABS } from './agent-tab-audio.js'
import { CLOSE_RESTORED_CHOICE, CLOSE_RESTORED_POLICY, closeRestoredSwitchView } from './restored-groups.js'

await i18nReady;
applyI18n(document)

const DEFAULTS = { ab_stealth: true, ab_notify: false, ab_cursor: false, ab_idle_detach_secs: 0, [MUTE_TASK_TABS]: true, [CLOSE_RESTORED_CHOICE]: false }
const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync

// ---- elements ----
const el = (id) => document.getElementById(id)
const dot = el('dot'), statusLabel = el('statusLabel'), statusSub = el('statusSub'), tabPill = el('tabPill')
const optNotify = el('optNotify'), optCursor = el('optCursor'), optIdleSecs = el('optIdleSecs')
const optMuteTaskTabs = el('optMuteTaskTabs')
const optCloseRestored = el('optCloseRestored'), closeRestoredLocked = el('closeRestoredLocked')
// The person's saved choice and the last managed answer the page saw.
let closeRestoredChoice = false
let closeRestoredManaged
const optStealth = el('optStealth'), cursorCard = el('cursorCard'), cursorLocked = el('cursorLocked')
const saved = el('saved')

// ---- settings ----
function loadSettings(cb) {
  if (!hasChrome) { cb({ ...DEFAULTS, ab_notify: true }); return }
  chrome.storage.sync.get(DEFAULTS, (s) => cb(s))
}
function save(patch) {
  if (hasChrome) chrome.storage.sync.set(patch)
  if ('ab_cursor' in patch || 'ab_stealth' in patch) queryStatus()
  flashSaved()
}
let savedTimer
function flashSaved() {
  saved.classList.add('show')
  clearTimeout(savedTimer)
  savedTimer = setTimeout(() => saved.classList.remove('show'), 1400)
}


// ---- connection status ----
function renderStatus(state) {
  // Keep an unconfirmed warning if the worker cannot answer the next query.
  if (Array.isArray(state?.cursorCleanupPending)) {
    el('cursorCleanupWarning').hidden = state.cursorCleanupPending.length === 0
  }
  const connected = !!(state && state.connected)
  dot.classList.remove('on', 'off')
  if (connected) {
    dot.classList.add('on')
    statusLabel.textContent = t('options_status_connected')
    statusSub.textContent = t('options_status_connected_detail')
    const n = state.tabCount | 0
    if (n > 0) { tabPill.textContent = n === 1 ? t('options_tabs_attached_one') : t('options_tabs_attached', n); tabPill.style.display = '' }
    else tabPill.style.display = 'none'
  } else {
    dot.classList.add('off')
    statusLabel.textContent = t('options_status_not_paired')
    statusSub.textContent = t('options_status_not_paired_detail')
    tabPill.style.display = 'none'
  }
}
let statusTimer
function scheduleStatus() {
  clearTimeout(statusTimer)
  statusTimer = setTimeout(queryStatus, 2000)
}
function queryStatus() {
  if (!(hasChrome && chrome.runtime && chrome.runtime.sendMessage)) { renderStatus({ connected: true, tabCount: 13 }); return }
  try {
    chrome.runtime.sendMessage({ type: 'ab-status' }, (resp) => {
      renderStatus(chrome.runtime.lastError ? { connected: false } : resp)
      // Poll while this settings page is open, including before storage has
      // propagated and after worker failures. An empty early reply is not final.
      scheduleStatus()
    })
  } catch { renderStatus({ connected: false }); scheduleStatus() }
}

// ---- wire up ----
el('ver').textContent = hasChrome ? 'v' + chrome.runtime.getManifest().version : 'v—'

loadSettings((s) => {
  optNotify.checked = !!s.ab_notify
  optMuteTaskTabs.checked = s[MUTE_TASK_TABS] !== false
  closeRestoredChoice = s[CLOSE_RESTORED_CHOICE] === true
  renderCloseRestored()
  followCloseRestored()
  optCursor.checked = !!s.ab_cursor
  optStealth.checked = s.ab_stealth !== false
  renderStealth()
  optIdleSecs.value = Number.isFinite(Number(s.ab_idle_detach_secs)) ? Number(s.ab_idle_detach_secs) : 0
})

optNotify.addEventListener('change', () => save({ ab_notify: optNotify.checked }))
optMuteTaskTabs.addEventListener('change', () => save({ [MUTE_TASK_TABS]: optMuteTaskTabs.checked }))
optCloseRestored.addEventListener('change', () => {
  closeRestoredChoice = optCloseRestored.checked
  save({ [CLOSE_RESTORED_CHOICE]: optCloseRestored.checked })
})

// A managed policy that sets closeRestoredAgentTabs decides instead of the
// switch: show its value, and keep the person's choice for when it is removed.
// A policy added, changed or removed while the page is open shows at once, and
// so does a choice saved elsewhere (another options page, Chrome sync).
function renderCloseRestored() {
  const view = closeRestoredSwitchView(closeRestoredManaged, closeRestoredChoice)
  optCloseRestored.checked = view.checked
  optCloseRestored.disabled = view.locked
  closeRestoredLocked.hidden = !view.locked
}
function followCloseRestored() {
  if (!hasChrome) return
  try {
    chrome.storage.managed?.get(CLOSE_RESTORED_POLICY, (managed) => {
      if (chrome.runtime.lastError) return
      closeRestoredManaged = managed
      renderCloseRestored()
    })
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'managed' && CLOSE_RESTORED_POLICY in changes) {
        closeRestoredManaged = { [CLOSE_RESTORED_POLICY]: changes[CLOSE_RESTORED_POLICY].newValue }
      } else if (area === 'sync' && CLOSE_RESTORED_CHOICE in changes) {
        closeRestoredChoice = changes[CLOSE_RESTORED_CHOICE].newValue === true
      } else {
        return
      }
      renderCloseRestored()
    })
  } catch {}
}
optCursor.addEventListener('change', () => save({ ab_cursor: optCursor.checked }))
optStealth.addEventListener('change', () => { save({ ab_stealth: optStealth.checked }); renderStealth() })

// Under stealth mode the cursor setting is kept but has no effect, so its row
// is greyed out and says why.
function renderStealth() {
  const locked = optStealth.checked
  optCursor.disabled = locked
  cursorCard.classList[locked ? 'add' : 'remove']('locked')
  cursorLocked.style.display = locked ? '' : 'none'
}
optIdleSecs.addEventListener('change', () => {
  const n = Math.max(0, Math.min(3600, Number(optIdleSecs.value) || 0))
  optIdleSecs.value = n
  save({ ab_idle_detach_secs: n })
})

el('copyCmd').addEventListener('click', () => {
  const cmd = el('silentCmd').textContent
  navigator.clipboard?.writeText(cmd).then(() => {
    const b = el('copyCmd'); const label = b.textContent; b.textContent = t('options_copied')
    setTimeout(() => (b.textContent = label), 1300)
  }).catch(() => {})
})

// Open external links (docs / repo / site) in a real tab. Every [data-href]
// anchor is wired the same way.
document.querySelectorAll('[data-href]').forEach((a) => {
  a.addEventListener('click', (e) => {
    e.preventDefault()
    const url = a.dataset.href
    if (hasChrome && chrome.tabs) chrome.tabs.create({ url })
    else window.open(url, '_blank')
  })
})

queryStatus()
setTimeout(queryStatus, 700)

// Site access (site-access.js): closes a password manager's menu on agent
// tabs, and grants element picking for every http(s) site at once.
const PICK_ALL = SITE_ACCESS
const optPickAll = el('optPickAll')
function loadPickAll() {
  if (!optPickAll || !chrome.permissions?.contains) return
  chrome.permissions.contains(PICK_ALL).then(granted => { optPickAll.checked = granted }).catch(() => {})
}
optPickAll?.addEventListener('change', async () => {
  const want = optPickAll.checked
  try {
    const done = want ? await chrome.permissions.request(PICK_ALL) : await chrome.permissions.remove(PICK_ALL)
    if (done) flashSaved()
  } catch {}
  loadPickAll()
})
chrome.permissions?.onAdded?.addListener(loadPickAll)
chrome.permissions?.onRemoved?.addListener(loadPickAll)
loadPickAll()
