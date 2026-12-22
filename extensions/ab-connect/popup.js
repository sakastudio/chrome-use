// Popup status page for chrome-use.
// Asks the service worker whether the native-messaging link to the local
// chrome-use CLI is live, and renders a paired / not-paired indicator.

import { t, i18nReady, applyI18n } from './i18n.js'
import { missingHostHint } from './native-host-hint.js'
import { SITE_ACCESS, hasSiteAccess } from './site-access.js'

await i18nReady;
applyI18n(document)

const dot = document.getElementById('dot')
const label = document.getElementById('statusLabel')
const sub = document.getElementById('statusSub')
const tabPill = document.getElementById('tabPill')
const hint = document.getElementById('hint')
const hintText = document.getElementById('hintText')
const hintCommand = document.getElementById('hintCommand')

let resolved = false
let statusEpoch = 0

// fork: 上流の配布物を取りに行く導入案内と、更新の案内・ボタンは出さない。
function render(state) {
  resolved = true
  const connected = !!(state && state.connected)
  dot.classList.remove('on', 'off')
  if (connected) {
    dot.classList.add('on')
    label.textContent = t('popup_status_connected')
    const n = state.tabCount | 0
    sub.textContent = t('popup_status_connected_detail')
    if (n > 0) {
      tabPill.textContent = n === 1 ? t('popup_tab_count_one') : t('popup_tab_count', n)
      tabPill.classList.remove('hidden')
    } else {
      tabPill.classList.add('hidden')
    }
    hint.style.display = 'none'
  } else if (state?.connectionState === 'connecting') {
    label.textContent = t('popup_status_connecting')
    sub.textContent = t('popup_status_connecting_detail')
    tabPill.classList.add('hidden')
    hint.style.display = 'none'
  } else {
    dot.classList.add('off')
    label.textContent = t('popup_status_not_paired')
    sub.textContent = state?.connectionError || t('popup_status_not_paired_detail')
    tabPill.classList.add('hidden')
    if (state?.standalone) {
      hint.style.display = 'none'
      hintCommand.textContent = ''
      return
    }
    hint.style.display = 'block'
    const missingHost = missingHostHint(state?.connectionError)
    hintText.textContent = missingHost
      ? t('popup_hint_install_host')
      : t('popup_hint_check_and_reopen')
    hintCommand.textContent = missingHost ? missingHost.command : 'chrome-use status'
  }
}

function queryStatus() {
  // A standalone preview has no native connection to confirm.
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    render({ connected: false, standalone: true, connectionError: t('popup_standalone') })
    return
  }
  const queryEpoch = ++statusEpoch
  try {
    chrome.runtime.sendMessage({ type: 'ab-status' }, (resp) => {
      // Acknowledge lastError even for a stale callback, then preserve any
      // newer query or pushed state that has already arrived.
      const error = chrome.runtime.lastError
      if (queryEpoch !== statusEpoch) return
      if (error) {
        render({ connected: false })
        return
      }
      render(resp)
    })
  } catch (e) {
    render({ connected: false })
  }
}

// Open external links (docs / repo / site) in a real tab (no inline handlers
// under MV3 CSP). Every [data-href] anchor is wired the same way.
document.querySelectorAll('[data-href]').forEach((a) => {
  a.addEventListener('click', () => {
    const url = a.dataset.href
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url })
    } else {
      window.open(url, '_blank')
    }
  })
})

document.querySelectorAll('[data-action="options"]').forEach((button) => {
  button.addEventListener('click', () => {
    if (typeof chrome !== 'undefined') chrome.runtime?.openOptionsPage?.()
  })
})

// Site access (site-access.js): offered here, where users look, rather than
// only in the options page. The click is the gesture Chrome's prompt needs.
async function renderSiteAccess() {
  const box = document.getElementById('siteAccess')
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return
  box.hidden = (await hasSiteAccess(chrome.permissions)) !== false
}
document.getElementById('siteAccessGrant')?.addEventListener('click', async () => {
  try { await chrome.permissions.request(SITE_ACCESS) } catch {}
  renderSiteAccess()
})
renderSiteAccess()

// Update an open popup even when the host confirms after the startup queries.
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'ab-host-state') {
      statusEpoch++
      render(message)
    }
  })
}

// Query now, then once more shortly after — opening the popup also nudges the
// service worker to (re)connect the host, which may complete a beat later.
queryStatus()
setTimeout(queryStatus, 700)

// Never leave the popup stuck on "Checking…" if the worker never answers.
setTimeout(() => {
  if (!resolved) render({ connected: false })
}, 1500)
