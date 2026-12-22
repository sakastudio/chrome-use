// この fork で止めた機能と、呼ばれたときに返す理由。
// 環境変数や設定では戻せない。外した権限と残した権限の理由は docs/fork/README.md。

const README = 'docs/fork/README.md';
export const FORK_GUIDE_URL = 'https://github.com/sakastudio/chrome-use/blob/hardened/docs/fork/README.md';
export const PANEL_DISABLED = `fork_disabled: この fork ではサイドパネル（エージェントの起動・Inspect & Ask・操作の録画・タブの貸し出し）を止めています（${README}）`;
export const UPDATE_DISABLED = `fork_disabled: この fork は拡張と CLI の更新確認・自動更新をしません。scripts/fork/ で手動更新してください（${README}）`;

const PANEL_MESSAGES = [
  'ab-agent-request', 'ab-conversation-window', 'ab-tab-grant',
  'ab-teach-start', 'ab-teach-stop', 'ab-teach-status', 'teach:event',
  'ab-inspect-start', 'ab-inspect-pick', 'ab-inspect-pick-cancel',
];
const UPDATE_MESSAGES = ['ab-cli-upgrade', 'ab-apply-update'];

/** 止めた機能へのメッセージなら理由を、そうでなければ null を返す。 */
export function forkRefusal(type) {
  if (typeof type !== 'string') return null;
  if (UPDATE_MESSAGES.includes(type)) return UPDATE_DISABLED;
  if (PANEL_MESSAGES.includes(type) || type.startsWith('inspect:')) return PANEL_DISABLED;
  return null;
}

/** AgentPanelBridge の代わり。native host へは何も送らず、要求は必ず理由つきで失敗する。 */
export function disabledPanelBridge() {
  return {
    pending: new Map(),
    request: () => Promise.reject(new Error(PANEL_DISABLED)),
    receive: message => message?.method === 'agentPanelReply',
    disconnect() {},
  };
}
