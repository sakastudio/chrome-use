// Version comparison and manual guidance for the unpacked fork.
import { FORK_GUIDE_URL } from './fork-policy.js';

export const MIN_CLI_VERSION = '1.5.235';

const SELF_UPGRADE = ['ready', 'unwritable', 'windows', 'disabled'];

function parse(version) {
  if (typeof version !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(version.trim());
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || null } : null;
}

/** -1 / 0 / 1 like a comparator; null when either side is not a version.
 *  A release outranks its own pre-releases (semver), which compare as text. */
export function compareVersions(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

const newer = (a, b) => compareVersions(a, b) === 1;

/** The `cli` record a host reports in its pong, validated; null when absent
 *  or malformed (an older host), so nothing CLI-related is shown. */
export function parseCliStatus(raw) {
  if (!raw || typeof raw !== 'object' || !parse(raw.version)) return null;
  const version = (v) => (parse(v) ? v : null);
  const last = raw.lastAutoUpgrade;
  return {
    version: raw.version,
    latest: version(raw.latest),
    onDisk: version(raw.onDisk),
    autoUpgrade: raw.autoUpgrade === true,
    selfUpgrade: SELF_UPGRADE.includes(raw.selfUpgrade) ? raw.selfUpgrade : 'disabled',
    lastAutoUpgrade:
      last && typeof last === 'object' && Number.isFinite(last.at) && typeof last.ok === 'boolean'
        ? { at: last.at, ok: last.ok, ...(typeof last.error === 'string' && last.error ? { error: last.error.slice(0, 300) } : {}) }
        : null,
  };
}

/** Whether the installed binary is newer than the host process running now. */
export function cliSwitchPending(cli) {
  return !!cli && newer(cli.onDisk, cli.version);
}

/** Only a locally replaced binary or an incompatible host needs a notice. */
export function versionNotices({ cli = null, legacyCli = false } = {}) {
  if (cliSwitchPending(cli)) {
    return [{ id: 'cli-switch', level: 'info', key: 'ext_version_cli_switch', args: [cli.onDisk] }];
  }
  if (cli && compareVersions(cli.version, MIN_CLI_VERSION) === -1) {
    return [{ id: 'cli-too-old', level: 'warn', key: 'ext_version_cli_too_old', args: [cli.version], command: FORK_GUIDE_URL }];
  }
  if (!cli && legacyCli) {
    return [{ id: 'cli-legacy', level: 'warn', key: 'ext_version_cli_legacy', args: [], command: FORK_GUIDE_URL }];
  }
  return [];
}
