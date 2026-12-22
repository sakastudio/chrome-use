# Site adapters — the cheapest path for "read structured data from site X"

Before you `open` + `snapshot` + click your way through GitHub/Reddit/Bilibili/etc.,
check whether a **site adapter** already exists. An adapter is a community-written JS
function that hits the site's own JSON API *from inside your logged-in tab* and returns
clean structured data — no clicking, no scraping, no screenshots. It's the same idea as
`eval`, packaged per-site.

The following commands use a reviewed adapter that is already installed.

```bash
chrome-use site list                         # what's installed (github/issues, reddit/search, …)
chrome-use site info github/issues           # an adapter's args + which domain it runs on
chrome-use site info github                  # every adapter in the pack, with args and a usage line
chrome-use site github/issues owner/repo --json   # run it → JSON (navigates there for you)
```

- Positional args fill the adapter's declared args **in order**; `--key value` overrides by name.
  If a `--key` name collides with a reserved global flag (`--state`, `--profile`, `--session`, …)
  it is consumed globally and never reaches the adapter — the CLI warns, and you should pass it
  **positionally** or after `--`: `chrome-use site demo/pr-list -- --state closed`.
- It navigates to the adapter's domain (reusing the current tab if you're already on it), so
  login-gated feeds (`bilibili/feed`, `twitter/...`) work because they run as *you*.
- If the current tab URL cannot be read, `site_domain_unverified` stops domain navigation
  before it starts. A URL-read timeout does not mean the tab is on another site.
  Check `get url` and `snapshot` before running the adapter again; do not reload blindly.
- The fork has no default sources, automatic sync or OpenCLI support.
  Use `site list` to see existing adapters. When none fits, use the browser
  workflow. A navigation hint lists adapters already on disk.
- To install a reviewed pack, register its local folder with `chrome-use site add
  <folder>` and run `chrome-use site update` explicitly. Read the adapter before
  running it in a logged-in page. A configured remote source may change between
  manual imports.

## When a site you keep driving has no adapter

If you work on the same site a lot and no adapter covers it, chrome-use adds
`siteAdapterSuggestion: {domain, actionsThisSession, daysUsed, message}` to one response (stderr:
`site adapter suggestion: …`). It comes once per site per session and at most every two weeks.
**Ask the user** whether to turn the steps you keep repeating there into an adapter. Don't write
one without a yes. If they agree:

1. First check `chrome-use site list` for an existing adapter. Then do the action that loads the data (search, scroll, open the list), then run
   `chrome-use site analyze`. It lists the API calls the page made, the state it embeds
   (`__NEXT_DATA__`, `__INITIAL_STATE__`, …) and any anti-bot vendor, and picks a strategy.
   Prefer, in this order: a public API; the site's own JSON API called from the page
   (`fetch(url, {credentials: 'include'})`); embedded page state; the DOM. Each step down breaks
   more often. Write `~/.chrome-use/my-sites/<name>/<cmd>.js` in the format above (`@meta` with
   `name`, `description`, `domain`, `args`, `readOnly`; then the `async function`).
2. Register the folder once and sync: `chrome-use site add ~/.chrome-use/my-sites`, then
   `chrome-use site update`. Keep your own adapters in that folder, not in `~/.chrome-use/sites`,
   because a sync rewrites `~/.chrome-use/sites`.
3. Run it: `chrome-use site <name>/<cmd> --json`. When the result looks right, record it:
   `chrome-use site verify <name>/<cmd> [args] --write-fixture`. Later, `site verify <name>/<cmd>`
   fails (exit 1) when a field disappears, changes type, or a list comes back empty, so a broken
   adapter shows up before you trust its output. The fixture keeps the shape only, never values. If it's generally useful, offer to send it to
   [chrome-use-sites](https://github.com/leeguooooo/chrome-use-sites). That opens a PR from the
   user's account, so ask before you do it.

`AGENT_BROWSER_SITES_NO_SUGGEST=1` turns the suggestion off.

## When the site is not signed in

An adapter that finds the site signed out (its API says 401, the page has no
user) returns `loginRequired: true`, so chrome-use treats it as a login wall
and not as an ordinary failure:

```js
const r = await fetch('/api/me', { credentials: 'include' });
if (r.status === 401) return { error: 'login_required', loginRequired: true, loginUrl: '/login' };
```

- `loginUrl` is optional: the site's sign-in page, absolute or relative to the
  page. `auth login --bwu` fills the page it is on, so give it when the site
  does not redirect there by itself.
- `error: "login_required"` or `"not_logged_in"` (or `"Not logged in"`) alone
  means the same, for adapters written before this.
- Without either, a run that **failed** still counts as signed out when one of
  the adapter's `fetch` calls got HTTP 401 or was redirected to a sign-in URL,
  or the tab ended on a sign-in page. A successful result is never changed.
  (`window.fetch` and XHR are not watched; call plain `fetch`.)
- A write adapter must check the login before it writes, and say so; do not
  report "not saved" for a request the site refused for want of a login.

What the caller sees: the command fails with `login wall: <host> is not
signed in (site <name>/<cmd> …)` on stderr and `loginWall: {source: "site",
spec, host, url, returnTo, loginUrl, evidence, rerunnable, hint}` in `--json`
(`evidence.source` is `adapter`, `http401`, `redirect` or `page`). When the
user has not decided for that host, `loginWall.ask` holds a question to relay
to them and one command per answer (sign in once, `auth autologin always
<host>`, `auth autologin never <host>`): **ask the user, never choose for
them** (`core/authentication`). With `always` stored for the host, chrome-use
signs in by itself and runs the command once more, adding
`loginWall.autoLogin` and `loginWall.rerun: {ok, error}`. It reruns a write only when the adapter
reported the login itself (`rerunnable: true`): a write whose failure was
inferred from a 401 or a redirect may have half-run, so it signs in and stops.

When the page is in the middle of a QR sign-in that waits on a
security-verification scan (`loginVerification` in the data, see
`core/authentication`), a signed-out adapter fails with `login verification:
…` instead: chrome-use neither asks about nor runs auto-login and opens no
page, because leaving the page would throw the verification away. Give the
user that QR code and run the command again after they have scanned it.

## Long text, local files, long runs

Write adapters (publish an article, upload a video) take one command each:

```bash
# Long text from a file or stdin instead of "$(cat post.md)"
chrome-use site csdn/article-publish --title "Hello" --markdown @post.md
cat post.md | chrome-use site csdn/article-publish --title "Hello" --markdown @-
chrome-use site csdn/article-publish --title "Hello" --markdown-file post.md

# A local file for an arg the adapter declares as "type": "file" (see `site info`)
chrome-use site douyin-creator/video-publish --video ./clip.mp4 --title "Hello"

# Keep going until the upload/publish is really done
chrome-use site bilibili-creator/video-publish --title "Hello" --tags a,b --until-done --timeout 10m
```

- `--key @path` reads the value from a file, `--key @-` from stdin, and `--key-file path`
  is the same thing spelled out. `@name` that is not a file stays literal (`--user @jack`);
  `@x.md` or `@dir/x` that does not exist is an error, so a typo is never posted as text.
  `--key \@text` passes a literal leading `@`.
- A `"type": "file"` arg takes a local path. The adapter attaches it to the page's file input
  itself, so there is no separate `upload` step and no selector to know. If `site info` shows no
  file arg, the adapter still expects a prior `chrome-use upload`.
- An adapter is not bound by the ~8s budget of one relay command: it runs in the page's
  background and is polled. `--timeout <300|90s|10m>` sets the total time (default: the
  adapter's `@meta.timeout`, else 120s).
- `--until-done` reruns the adapter while it returns `status: "incomplete"` / `"uploading"`, or
  when a page navigation ended the run, until it finishes or the timeout passes (default 600s).
  Without it you get that status back and rerun the same command yourself. Do not wrap the
  command in your own retry loop.
- A `status: "timeout"` error means the adapter was still running when time ran out. The page
  may still finish; check it before rerunning a publish.
- Progress the adapter reports is printed to stderr and returned as `progress` in `--json`,
  with `attempts` and `elapsedMs`.

### Writing an adapter that uses these

```js
/* @meta
{
  "name": "demo/video-publish",
  "domain": "creator.example.com",
  "timeout": 600,
  "args": {
    "title": {"required": true},
    "video": {"required": true, "type": "file", "input": "input[type=file]"}
  }
}
*/
async function(args) {
  args.progress('uploading ' + args.video.name);      // {path, name, size, setOn}
  await args.video.setOn();                           // or setOn('#other-input')
  // ... wait for the upload, fill the form; args.budgetMs is the time this run has
  return { status: 'submitted' };
}
```

`setOn` resolves once the file is on the input (the same mechanism as `chrome-use upload`). The
page only names the selector; it can never choose the path. A navigation ends the run, so
return `status: "incomplete"` before a step that navigates, or keep each step repeatable and
let `--until-done` rerun it. `"retryStatuses": [...]` in `@meta` replaces the default
`["incomplete", "uploading"]`.

**Input the page can trust: `args.ui` (chrome-use 1.5.253+).** An adapter's own `el.click()`,
`dispatchEvent` and `execCommand` produce `isTrusted: false` events with no pointer movement or
key presses, which a site's bot checks can see. For a write adapter (publish, delete, comment,
follow), ask the daemon to do the input instead; it uses real CDP input at human pace (curved
pointer path, press dwell, varied keystroke gaps), whatever the vendor detector thinks of the site:

```js
await args.ui.click(el)                          // an Element, or a CSS selector string
await args.ui.hover(el)
await args.ui.type(el, '标题 title', { clear: true })  // clicks to focus; ASCII as key presses
                                                 // (Shift for capitals), Chinese/emoji in IME-sized commits
await args.ui.typeHere('#话题')                    // into what has focus, at its caret (rich editors)
await args.ui.press('Enter')                     // chords too: 'Mod+a' (Cmd on macOS, else Ctrl)
await args.ui.press('Backspace', { repeat: 5 })
await args.ui.scroll(el)                         // wheel it into view in its scroll container
await args.ui.scroll(600)                        // or wheel the page by a distance
```

**Run where the page cannot see you: `"world": "isolated"` (chrome-use 1.5.259+).** An adapter
normally runs in the page's main world, so its `querySelector`, `fetch` and the like go through
any wrapper the page installed. With `"world": "isolated"` in `@meta` it runs in the tab's
isolated world: same DOM, cookies and storage, its own JS, nothing the page wrapped is called.
What only page JS has (a React fiber or other element expando, an app store, the page's own
signed `fetch`) comes through `args.page(fn, ...args)`: `fn` is sent by its source and run in
the main world with the JSON `args`, and its JSON result comes back. It cannot see the
adapter's variables, and it takes a selector, not an element. Older chrome-use ignores the key
and runs in the main world: `const page = args.page || ((fn, ...a) => fn(...a))`. A `fetch`
from the isolated world sends cookies but skips the page's own wrapper, so sites that sign
their requests in a fetch wrapper (Douyin's `/janus`, Xiaohongshu's client) need `args.page`.

An argument the adapter declares always wins over a helper of the same name (1.5.279+): an
adapter with its own `page` arg for pagination gets the number it was passed, and reaches the
helpers as `args.cu.page`, `args.cu.ui`, `args.cu.progress`. `args.cu` holds every helper and
is there for all adapters.

Each call wheels the element into view first, lands on a point inside it, and rejects with a
message when the element is gone, has no size, or is covered by something else (it names what).
Each call costs a round trip to the daemon (~0.1-0.3s plus the human pacing), so keep pure reads
and waiting in the page. Feature-detect for older chrome-use: `if (args.ui) await args.ui.click(el); else el.click()`.


Adapter file arguments passed to `file.setOn(element)` use the same native/relay upload path as ordinary `upload`. Chrome's explicit `Not allowed` refusal falls back to relay byte streaming without adding input markers; non-file targets are refused before delivery. Other native errors return `action_outcome_unknown` rather than replaying an unconfirmed upload. The result reports the live attached count and preserves an empty/cleared-input warning; a delivered file still needs the adapter's preview or application-state verification.

File objects advertise `elementRelayUpload: true` when element targets share the relay-safe path. Adapters can require this capability before input instead of guessing from the CLI version.

Native adapters with `coverFrame` metadata support `--cover-mode frame:1.5 --cover-video ./clip.mp4 --cover-output ./cover-1.5.png`. FFmpeg extracts the explicitly requested local frame before browser interaction, retains a new PNG without overwriting, and hands it to the adapter's normal verified image-upload path. Missing frames fail. Near-black/nearly uniform frames return `cover_frame_review_required`; review the saved file and choose another timestamp, or explicitly use `--allow-dark-cover true` with a new output path. This pixel heuristic does not assess cover quality. The adapter must still verify both requested crop previews and the final selection. Douyin applies the extracted image to both ratios. No platform AI or timeline interaction is used. Custom adapters must explicitly opt in; existing schemas stay unchanged. Existing-work cover updates remain separate and unverified.
