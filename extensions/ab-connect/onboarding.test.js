import assert from 'node:assert/strict'
import test from 'node:test'
import { renderHostSetup, needsHostSetup, HostSetupTracker, agentNextStep, onboardingAgents, agentSummary } from './onboarding.js'
import { FORK_GUIDE_URL } from './fork-policy.js'

const missing = { connected: false, connectionState: 'disconnected', connectionError: 'Specified native messaging host not found.' }

test('host onboarding renders the manual fork guide and local host registration', () => {
  const node = (tag) => ({
    tag, children: [], append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }, addEventListener() {},
  });
  const host = node('section');
  renderHostSetup(host, { document: { createElement: node }, t: key => key });
  assert.equal(host.children.find(child => child.tag === 'a').href, FORK_GUIDE_URL);
  assert.ok(host.children.some(child => child.children.some(code => code.textContent === 'chrome-use extension install')));
  assert.equal(host.children.some(child => child.tag === 'button'), false);
});

test('only a missing native host starts the guide', () => {
  assert.equal(needsHostSetup(missing), true)
  assert.equal(needsHostSetup({ ...missing, connectionError: 'Native host has exited.' }), false)
  assert.equal(needsHostSetup({ ...missing, connectionState: 'connecting' }), false)
  assert.equal(needsHostSetup({ connected: true }), false)
  assert.equal(needsHostSetup({ ...missing, standalone: true }), false)
  assert.equal(needsHostSetup(null), false)
})

test('the guide stays up through retries and reports completion once', () => {
  const tracker = new HostSetupTracker()
  assert.equal(tracker.update({ connected: false, connectionState: 'disconnected', connectionError: 'other' }), false)
  assert.equal(tracker.update(missing), true)
  assert.equal(tracker.update({ connected: false, connectionState: 'connecting' }), true)
  assert.equal(tracker.completed, false)
  assert.equal(tracker.update({ connected: false, connectionState: 'disconnected', connectionError: 'Access denied' }), false)
  assert.equal(tracker.update(missing), true)
  assert.equal(tracker.update({ connected: true, connectionState: 'connected' }), false)
  assert.equal(tracker.completed, true)
  // A user who was never shown the guide never "completes" it.
  const quiet = new HostSetupTracker()
  quiet.update({ connected: true })
  assert.equal(quiet.completed, false)
})

test('each agent gets its next step from discover and agentInspect', () => {
  assert.deepEqual(agentNextStep('codex', { executable: null }), { id: 'codex', name: 'Codex', state: 'install', url: 'https://developers.openai.com/codex/cli' })
  assert.equal(agentNextStep('codex', undefined).state, 'install')
  const out = agentNextStep('codex', { executable: '/x/codex' }, { account: { status: 'reportedSignedOut' } })
  assert.deepEqual(out, { id: 'codex', name: 'Codex', state: 'signIn', command: 'codex login' })
  assert.deepEqual(agentNextStep('claude', { executable: '/x/claude' }, { account: { status: 'reportedSignedIn', kind: 'claude.ai' } }), { id: 'claude', name: 'Claude Code', state: 'ready', kind: 'claude.ai' })
  const unknown = agentNextStep('opencode', { executable: '/x/opencode' }, null, true)
  assert.equal(unknown.state, 'unverified')
  assert.equal(unknown.command, 'opencode auth login')
  assert.equal(unknown.failed, true)
  assert.equal(agentNextStep('gemini', { executable: '/x' }), null)
})

test('the list follows what the host can chat with', () => {
  assert.deepEqual(onboardingAgents(['codex', 'claude', 'opencode', 'pi', 'gemini']), ['codex', 'claude', 'opencode', 'pi'])
  assert.deepEqual(onboardingAgents(undefined), ['codex', 'claude'])
  assert.deepEqual(agentSummary([{ state: 'install' }, { state: 'signIn' }, null]), { anyReady: false, anyInstalled: true })
  assert.deepEqual(agentSummary([{ state: 'install' }]), { anyReady: false, anyInstalled: false })
  assert.equal(agentSummary([{ state: 'ready' }]).anyReady, true)
})
