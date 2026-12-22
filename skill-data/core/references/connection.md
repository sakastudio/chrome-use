# Connecting to Chrome

## Driving the user's real, already-open Chrome (extension)

Use the **extension connect** flow to drive the user's *live*, logged-in Chrome
window (their real session) rather than a fresh browser. One-time setup:
For installation, updates and rollback, follow the fork guide at https://github.com/sakastudio/chrome-use/blob/hardened/docs/fork/README.md . Use a reviewed revision and the local scripts in `scripts/fork/`.
After that, plain `chrome-use open <url>` auto-connects through the relay (so
Chrome's "Allow remote debugging?" popup never fires); `chrome-use extension
connect` (alias `reconnect`) is the explicit form, and the CLI self-heals
transient relay drops — usually just retry the command.

The extension popup shows Connected only after a reply from the native host.
While confirmation is pending it shows Connecting; missing-host errors are shown
verbatim. With an older host that does not answer the initial ping, the first
real CLI command can confirm the connection. This status confirms the host link,
not that every page or frame is drivable.

Enabling **Stealth mode** or disabling **Agent cursor** in extension settings
queues removal of existing cursor hosts (including ripples) and `window.__abCursor`
after any in-flight draw. Cleanup uses existing debugger connections and checks
that the host and global are gone. Detached or unreachable tabs remain pending,
with a warning in settings and tab IDs in the relay's `ABExt.state.cursorCleanupPending`.
Reload affected pages before relying on stealth. Cleanup retries on normal
reattachment; changing the setting does not force a debugger attachment.

A restricted or detached child-frame command returns its error without detaching
the parent tab. Top-level recovery retries against the recovered tab ID, rather
than reusing an obsolete target. Re-read the page before retrying a failed frame action.
If a top-level action is interrupted after dispatch, the relay does not replay it
unless the command is safe to repeat or Chrome explicitly rejected it before dispatch.
`action_outcome_unknown` means the action may already have executed; JSON reports
`retryable: false`. Observe the current page before choosing another action.
`kept_ref_unverified` (JSON `retryable: false`, whatever cause it quotes) means a
ref kept after a failed post-action capture could not be confirmed live: nothing
was acted on and nothing is retried or recovered. Run `snapshot -i`.

- **`--launch`** opens an isolated, empty test profile (no cookies/login/extensions,
  relay off) — use when a clean browser is fine. On macOS this path disables
  Chrome's code-sign clone so interrupted automation sessions do not leak disk.
- **`--profile auto`** (or `AGENT_BROWSER_PROFILE=auto`) reuses the user's real
  Chrome profile — real cookies, login, extensions.
- Many profiles? See [Choosing a profile](#choosing-a-profile) below.

**Per-agent isolation is automatic:** each `--session <name>` gets its own colored
Chrome tab group + dedicated daemon and drives only tabs it created or explicitly
adopted, so
concurrent agents share one real Chrome without cross-talk and never touch
unadopted user tabs. With no `--session` / `AGENT_BROWSER_SESSION`, the name is
derived as `cu-<repo>-<tag>`, where `<tag>` hashes the first of these that is
set: an **agent** id (`AGENT_BROWSER_SESSION_ID`, `OPENCODE_PID`,
`CODEX_THREAD_ID`, `CMUX_SURFACE_ID`, `CMUX_CLAUDE_PID`, `CLAUDE_PID`), then a
conventionally-named one, then a **terminal** id (`TERM_SESSION_ID`,
`ITERM_SESSION_ID`, `TMUX_PANE`, `WT_SESSION`, …) — agent ids outrank terminal
ids, because two agents in one terminal tab share the terminal's. With none of
them set it falls back to the shared `default`. A command run from another
directory reuses the live daemon carrying the same tag, so tabs and refs survive
`cd` (explicit `--session` still wins). `chrome-use doctor` prints the name and
the variable it was keyed on. `adopt
<url|targetId>` drives a pre-existing tab on demand; OAuth/SSO popups and
cross-process redirects are followed automatically.

**Anti-detection ranking: real logged-in Chrome (extension connect) > headed launched
browser > headless (forbidden).** **Silent by default** — new tabs open un-focused and
ordinary actions do not force-front a tab. Emulated focus does not ensure frames from minimized Windows windows. `screenshot --allow-window-restore` is an explicit Windows relay exception: it restores the bound window to normal and leaves it restored, with possible focus changes; use it only within the user’s authorization.
`--humanize` adds human-like input; `chrome-use cf-status` checks/reuses Cloudflare
clearance.

Full detail: `chrome-use skills get real-chrome`

## Standalone Moli over CDP

Start `moli serve --host 127.0.0.1 --port 9222 --layout` in a separate terminal.
Use `chrome-use --session moli --cdp 9222 open <url>` and keep the same session
and port for subsequent commands. On macOS arm64, chrome-use 1.5.296 with Moli
1.1.29 passed navigation, snapshot refs, fill and click readback, PNG capture
and tab cleanup on two local fixtures. Stop the Moli process when finished.

## Status, browser choice, and other people's tabs

`chrome-use status` reads extension state without a session daemon or debugger command. Stale relay files do not count as online. A healthy relay does not prove
that an individual page renderer responds; verify the intended page separately.

The `RELAY LISTENER` column in `browsers` reports a TCP check. Use `status --browser <profile>` to confirm an extension reply. When the selected port is already listening, `connect --browser` waits there without requesting another window.

For a disconnected profile, read the Chrome process state, native host
registration and live relay separately. If the process state is unknown, check
whether Chrome is open. If Chrome is stopped, open the target profile.
If the registration needs repair or its extension popup says **Not paired**,
register the fork host and reload the unpacked extension in that profile.
A paired extension with no live relay may have an idle worker. Open its popup or reload it at `chrome://extensions`, then check
`chrome-use browsers` again.

`status`, `extension status`, and doctor's relay check read `ABExt.state` over one diagnostic connection with a total 10-second budget. An error reply falls back to `ABExt.inspectTab` on that same connection. They send no debugger commands. The debugger summary passively counts answered commands (including non-timeout errors) and timeouts with “in the last 10 min” for a full reporting window, otherwise “since the extension worker started <age> ago” (whole seconds below 120 seconds, such as “45s”; whole minutes otherwise, such as “3 min”). No samples means “not exercised”; an older extension without health data reports that explicitly. Counts use bounded one-second buckets and reset when the service worker restarts. If commands keep failing, reload the chrome-use extension at `chrome://extensions` or restart Chrome.

New native hosts acknowledge diagnostic connections and skip `attachAll`. A still-running older host performs its usual `attachAll` once; the diagnostic notice recommends reloading the extension after upgrading to start the new host. Possible duplicate extensions are identified from sidecar identities and concurrent TCP liveness checks with a one-second limit and no WebSocket handshake. Matching account/browser with distinct extension ids does not prove a shared Chrome profile: disable one only if both are installed in the same profile.

JSON health contains only `transportResponsive`, `hostDiagnostic`, `debugger`, and `extensionHealth` (`windowMs`, `workerAgeMs`, `answered`, `timedOut`, `lastTimeout`, or null). `connectedProfiles` and `warnings` remain available. `extension status --json` retains `relayUp` as endpoint presence; `status --json` uses an extension transport reply. For a version mismatch, follow the manual fork update procedure in `docs/fork/README.md`. Only `installType: development` identifies a development install. On macOS/Linux, doctor shows one-minute system load and CPU count; load above twice the CPU count warns and adds a hint to relay/CDP timeout errors.

Plain `open` connects through the extension relay after one-time extension
setup; `extension connect` reconnects explicitly. `--launch` uses an isolated
empty test profile that does not carry the user's login. Headed is the default.

Task session isolation is automatic when an agent/terminal identity is
available; otherwise it falls back to shared `default`. Use `--session <name>`
for explicit isolation and reuse that name. `--browser <name>` pins a
profile. `browsers` lists Chrome profiles; `tab list` lists session tabs.
Adopt an existing user tab only when needed for the request. Do not close,
navigate, or reconfigure unrelated tabs or sessions.

## Opt-in native focus recovery

`--allow-focus-recovery` authorizes one native Escape recovery for this invocation only. On Windows extension relay with extension 0.5.103 or later and a recovery-capable native host, a protected Bitwarden menu blocking debugger access may trigger a brief focus change to the bound agent window. Native foreground verification waits at most 500 ms after that single focus request; it never requests focus again. It requires an active agent-owned tab in a non-minimized window containing only agent tabs, verifies the same page and native menu, and attempts to restore the original foreground afterward.

It refuses an ambiguous target, unsupported platform, or changed user input. The default remains disabled; no environment variable, config, or reused daemon grants permission. The original operation runs only after a read-only probe confirms access; an operation with an unknown result is never replayed.

The invoking Windows CLI can request foreground eligibility for the verified Chrome parent after matching the CLI, daemon and native host to the same binary build. This grants no authority to the daemon and performs no activation or input. Windows may deny the request. `nativeFocus.foregroundAuthorization` distinguishes `Admitted`, `AlreadyForegroundProcess`, `OsDenied` and legacy `Unavailable`; admission alone proves neither focus nor key delivery. Update and restart mismatched native hosts before a new attempt; never retry an unknown-effect operation blindly.

JSON `nativeFocus` and warnings report input admission and restoration separately. OS input admission does not prove delivery, and restoration may remain unconfirmed. macOS currently provides only a read-only permission probe, without native focus recovery.

```bash
chrome-use --allow-focus-recovery click @e1
```

## Choosing a profile

Each Chrome profile is its own login: one may hold the work GitHub account,
another the personal one. Pick the profile before the task, not after a login wall.

1. `chrome-use browsers` lists every profile: display name, directory,
   account, connected, default (used without `--browser`), and the one this
   session uses.
2. `chrome-use browsers --who <domain>` shows which profiles look signed in
   to a site. It reads cookie names from disk, never values, and opens no tab.
   "signed in" is a known login cookie; "session cookies present" only suggests a login.
   On macOS, an unavailable PATH sqlite3 executable can fall back to
   `/usr/bin/sqlite3` (missing or unsupported-format startup errors only).
   Execution permission denials and started-query failures remain explicit;
   locked/corrupt stores are not retried through a different executable.
3. Pin the session with `--browser <name>`. It accepts a display name
   (`Davian`), a unique name prefix (`d`), a directory (`"Profile 14"`), an
   email, or an id; `AGENT_BROWSER_PROFILE` takes the same values.
   A prefix that fits several profiles is an error listing them; use the directory.
   The session stays on that profile until closed.
   `open` and a session's first command print `profile: <name> (<dir>, <email>) — <why>`.
   `--json` returns the same as a `profile` field.
4. On a login wall, fix the login in that profile (`core/authentication`,
   `auth login --bwu`). Do not switch to another profile.

**Connecting another profile.** Load the unpacked fork in that profile first.
`chrome-use connect --browser <name>` can request a window in the selected
profile and waits for its relay. Ask the user before requesting a window.
If the extension is disabled, follow the reported reason and reload the
unpacked fork in `chrome://extensions`.

**Defaults.** In `~/.chrome-use/config.json`:

```json
{"profiles": {"default": "Leo",
  "routes": [{"match": "dash.cloudflare.com", "profile": "Leo"},
             {"match": "github.com/acme/*", "profile": "Davian"}]}}
```

A session's first connect without `--browser` goes through these in order:

1. the first route matching the first `open` URL (host plus subdomains;
   the path is a prefix or `*` glob);
2. a ChooseBrowser rule;
3. `default`;
4. the only connected profile. With several, stop and choose `--browser` explicitly. Never guess from focus or connection order.

The profile line names the rule that chose.

**A ChooseBrowser rule is binding.** chrome-use never opens a rule's site in
a different profile:

- If the rule's profile is not connected, the command fails, naming the rule
  and `chrome-use connect --browser <profile>` (can open a window in that
  profile, so ask the user first). It does not fall through to `default` or
  the focused profile.
- A running session never switches profiles. If it is bound to profile X and
  `open` / `goto` / `navigate` / `tab new <url>` targets a site whose rule
  names profile Y, the command fails. Use a new `--session` (it picks Y), or
  pass `--no-choosebrowser` to open it in X anyway.

`--browser` and config routes still win over a rule. A rule naming a profile
that no longer exists on this machine does not block anything: the command
runs with normal selection and prints one warning (`warning` in `--json`).
A rule whose key fits several profiles (one account signed in to two of
them) is refused, since picking one would be a guess.

The check covers every navigation, not just direct commands: each `batch`
step (a batch whose sites need different profiles is refused before any step
runs), MCP tool calls, and script steps. `chrome-use doctor`
lists each rule and whether its profile is connected.

Load the unpacked extension in each profile you intend to use. The fork's host
registration does not install a managed Chrome policy.

An empty tab list or one stale tab is not proof the browser disconnected.
Read the error before restarting anything. For setup/version failures, use
`doctor --offline --quick`; load `core/troubleshooting` for diagnosis.


Chrome refuses debugger access to a web tab while another extension's frame is
in it, most often a password manager's inline autofill menu (Bitwarden,
1Password, ...) that opens next to a focused login or card field. The error
names the password managers installed in this Chrome. The menu closes when the
tab is hidden and shown again. For a tab the session created that is in front,
chrome-use does that itself (a blank tab for a moment) and repeats the command if
repeating it is harmless (a read, `fill`, `select`); a click or key press is not
repeated and the error says so. For a background tab in a window with the
user's own tabs (where agent tabs open by default), it activates a blank tab in
its agent window instead: Bitwarden closes the menu of a tab that is not in
front whenever another tab is activated, so the user's window, its front tab
and the focus stay as they were. The agent window is kept minimized for the
session (one blank tab, closed with the session): the first time it is seen for
about a second while it minimizes, later times nothing shows. An agent window
that already holds other agent tabs (`--window dedicated`) is used as it is and
not minimized. A locked vault, or another password manager, may
not do that; the error then says so. A background tab is never brought to the
front on its own: the error gives the exact `extension call tabs.update`
command that does it (`tab select --activate` cannot, it needs the debugger
first).
1Password can keep a frame in a sign-in page with nothing shown, so there is no
menu to close. On a tab the session created, `--clear-extension-frames` (or
`AGENT_BROWSER_CLEAR_EXTENSION_FRAMES=1`, ab-connect 0.5.108+, site access on)
removes other extensions' frames from that page through an isolated-world
script, then repeats the command when that is harmless. That extension's widget
is gone from the page until a reload or the next page. Without it, hand the step
to the user in one command: `session handoff --wait --note "<what to do>"`.
Reattaching does not help. To avoid it, fill those fields with `fill` rather than
`type --key-events`, turn the extension's inline menu off for the site, or use a
`--launch` profile.

If a page command still reports `debugger_access_denied`, read
`data.extensionFrameCleanup.status` and `detail`. The status distinguishes
`not_requested`, `not_attempted`, and `not_applicable` from `none_removed`,
`still_blocked`, and `unconfirmed`. The `removed` status means Chrome accepted
a frame-tree read after removal; a later snapshot can still be denied.
Keep the form in its current tab. Ask the user to close the visible menu or
hide the extension's autofill prompt on that site, then resume with
`snapshot -i` in the same session.
On the extension relay the error also names what is left to try: with
`not_requested`, the `--clear-extension-frames` opt-in for a tab this session
opened; when cleanup lacks site access, the "Allow on all sites" grant; and when
cleanup lacks site access or ran without unblocking the tab (`none_removed`,
`still_blocked`), a separate isolated browser for a step that does not need
the profile's sign-in: `chrome-use --session <new-name> --launch open <url>`
(no extensions, no cookies; the blocked tab stays open).

Relay navigation makes up to three bounded access checks while waiting for a
lifecycle event. A confirmed debugger access denial ends the wait early; a
successful check or a transient failure does not substitute for page readiness.
Fast pages can finish before any check is sent.

For isolated development, set `CHROME_USE_RELAY_DIR` to the same absolute
directory when installing the native host and running the CLI. On macOS/Linux,
`extension install` pins the installation's `HOME` and relay override in its
launcher, so Chrome cannot redirect that host into the ordinary registry by
starting it under another HOME. An install with no relay override generates a
launcher that clears any inherited override. Re-run the install with the intended
environment to refresh an older launcher. Private rigs should set
`CHROME_USE_NO_BROWSER_SCAN=1` and pass `--user-data-dir` for the explicit test
profile. This disables discovery of other running browsers. Combine
this with unique session names and an explicit `--browser` ID. Relative relay
paths are rejected before discovery. Omit the override for ordinary discovery.

The fork disables the agent side panel, Inspect & Ask and the mobile gateway.

## Remote Linux browser acceptance

Chrome may reduce `navigator.languages` to its first preferred language for privacy. With `AGENT_BROWSER_LOCALE=ja-JP`, the stealth benchmark accepts matching page/worker lists of `ja-JP` or `ja-JP,ja`; wrong locales, disagreement and missing results still fail. It does not disable Chrome's language reduction. Native GPU availability and site challenge outcomes must be measured on the actual host; other detector failures still make the benchmark fail.

Run the CLI and browser on the SSH host. Prefer headed Chrome on a real or virtual display (for example Xvfb); the default headed launch preserves native CPU, GPU, screen, UA Client Hints and iframe functions across pages and workers. Keep the CDP port on loopback if attaching over an SSH tunnel. Configure the display and browser executable on that host explicitly.

`AGENT_BROWSER_ALLOW_HEADLESS=1` permits a compatibility fallback, not an undetectable browser. Headless page UA patches cannot conceal Worker or Service Worker fingerprints. `stealth status` includes `headless`, `scope` and `warnings`, and marks a known headless launch as needing attention even when the basic page probes pass. Recheck public detectors on the actual host; cloud-provider IPs, graphics support, fonts and site policies still affect results. Do not infer Cloudflare or real-account acceptance from one detector.

Native CDP IME input can produce an untrusted `compositionend`. Keep that evidence when reporting a detector pass; do not rewrite event trust or dispatch synthetic events to conceal it.
