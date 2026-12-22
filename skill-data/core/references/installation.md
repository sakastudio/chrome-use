# Install and update the fork

For installation, updates and rollback, follow the fork guide at https://github.com/sakastudio/chrome-use/blob/hardened/docs/fork/README.md. Use a reviewed revision and the local scripts in `scripts/fork/`.

The setup registers the native host with `chrome-use extension install`. In
the intended Chrome profile, load the directory exported by
`scripts/fork/export-extension.mjs` via Developer mode at `chrome://extensions`.
The extension is named **chrome-use fork (手動更新)**.

Use `chrome-use browsers` and `chrome-use --browser <profile> status` to verify
the selected profile and live host after reloading the extension. Use
`chrome-use doctor --quick --offline` for local diagnostics.

`chrome-use skills get core` reads the local guides. To refresh a runner’s
installed copy after replacing the binary, use `chrome-use skills install`
and select the intended runner. The fork performs no automatic update check.
