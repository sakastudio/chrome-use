// fork で止めた機能が、理由つきで断られ、native host へ何も送らないことを試す。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { disabledPanelBridge, forkRefusal, PANEL_DISABLED, UPDATE_DISABLED } from './fork-policy.js';
import { AgentPanelBridge } from './agent-panel-bridge.js';

const source = readFileSync(new URL('./background.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'));

// 実際の onMessage の受付を、送信元の検査より前から最後まで動かす。
function handler() {
  const start = source.indexOf('chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {');
  const end = source.indexOf('\n});', start);
  assert.ok(start >= 0 && end > start);
  const posted = [];
  let listener;
  vm.runInNewContext(source.slice(start, end + 4), {
    forkRefusal,
    postToHost: message => posted.push(message),
    port: { postMessage: message => posted.push(message) },
    chrome: { runtime: { id: 'own', getURL: path => `chrome-extension://own/${path}`, onMessage: { addListener: fn => { listener = fn; } } } },
    isAgentPanelSender: () => true,
  });
  return { posted, send(type, extra = {}) {
    let reply;
    const pending = listener({ type, ...extra }, { id: 'own', url: 'chrome-extension://own/sidepanel.html' }, value => { reply = value; });
    return { reply, pending };
  } };
}

test('every stopped message is refused with its reason, even from the extension\'s own pages', () => {
  const h = handler();
  for (const [type, reason] of [
    ['ab-agent-request', PANEL_DISABLED], ['ab-conversation-window', PANEL_DISABLED], ['ab-tab-grant', PANEL_DISABLED],
    ['ab-teach-start', PANEL_DISABLED], ['ab-teach-stop', PANEL_DISABLED], ['ab-teach-status', PANEL_DISABLED], ['teach:event', PANEL_DISABLED],
    ['ab-inspect-start', PANEL_DISABLED], ['ab-inspect-pick', PANEL_DISABLED], ['ab-inspect-pick-cancel', PANEL_DISABLED], ['inspect:deliver', PANEL_DISABLED],
    ['ab-cli-upgrade', UPDATE_DISABLED], ['ab-apply-update', UPDATE_DISABLED],
  ]) {
    const { reply, pending } = h.send(type, { operation: 'conversationCreate', params: { agentId: 'claude' }, tabId: 1 });
    assert.equal(pending, false, type);
    assert.equal(reply.success, false, type);
    assert.equal(reply.error, reason, type);
    assert.match(reply.error, /^fork_disabled: .*docs\/fork\/README\.md/, type);
  }
  assert.deepEqual(h.posted, []);
});

test('site approvals and the status page are not refused', () => {
  for (const type of ['ab-site-permission', 'ab-status', 'ab-host-retry', undefined, 7]) assert.equal(forkRefusal(type), null, String(type));
});

test('the worker\'s bridge rejects every panel operation and keeps the shape its callers use', async () => {
  const bridge = disabledPanelBridge();
  const real = new AgentPanelBridge({ send() {} });
  for (const key of Object.keys(bridge)) assert.equal(typeof bridge[key], typeof real[key], key);
  for (const operation of ['discover', 'conversationCreate', 'conversationSend', 'configApply', 'inspectDeliver'])
    await assert.rejects(bridge.request(operation, {}), { message: PANEL_DISABLED });
  assert.equal(bridge.receive({ method: 'agentPanelReply' }), true);
  assert.equal(bridge.receive({ method: 'pong' }), false, 'other host messages still reach the relay');
  assert.equal(bridge.pending.size, 0);
  assert.match(source, /const agentPanelBridge = disabledPanelBridge\(\);/);
  assert.doesNotMatch(source, /new AgentPanelBridge|method: 'agentPanel'/);
});

test('the manifest keeps the native-messaging id, names the fork and has no update source', () => {
  assert.match(manifest.name, /fork/);
  assert.notEqual(manifest.name, 'chrome-use');
  assert.ok(manifest.key, 'the key pins ciiljdlhdpfckdcfkphgmfalanpdejep');
  assert.equal(manifest.update_url, undefined);
  assert.equal(manifest.externally_connectable, undefined);
  assert.doesNotMatch(source, /onMessageExternal|onConnectExternal/);
});

test('extension pages and the worker may connect only to the extension itself', () => {
  const csp = manifest.content_security_policy.extension_pages;
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self';/);
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(csp, /https?:|\*/);
});

test('acceptance hooks that the manifest key would switch on are gone', () => {
  assert.doesNotMatch(source, /__chromeUseAcceptance|__chromeUseInspect|__abConnectSimulate/);
});
