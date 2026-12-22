# Fork build and test workflow

Check out the reviewed revision and use the repository’s development rules in
`AGENTS.md`.

```bash
node --test extensions/ab-connect/*.test.js
cargo test --locked --manifest-path cli/Cargo.toml
cargo build --release --locked --manifest-path cli/Cargo.toml
```

Use a separate HOME and Chromium data directory for browser acceptance.
Follow the guide for manual installation, rollback and upstream review.

https://github.com/sakastudio/chrome-use/blob/hardened/docs/fork/README.md
