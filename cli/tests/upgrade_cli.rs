//! Verify the fork policy at the public CLI entry points.
#![cfg(unix)]

use serde_json::Value;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::process::{Command, Output};
use tempfile::TempDir;

fn run(home: &TempDir, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_chrome-use"))
        .args(args)
        .current_dir(home.path())
        .env_clear()
        .env("HOME", home.path())
        .env("PATH", home.path())
        .env("CHROME_USE_AUTO_UPGRADE", "1")
        .env("AGENT_BROWSER_SITES_TTL_DAYS", "0")
        .output()
        .unwrap()
}

#[test]
fn update_entry_points_fail_without_running_the_downloader() {
    let home = tempfile::tempdir().unwrap();
    let curl = home.path().join("curl");
    fs::write(&curl, "#!/bin/sh\n: > \"$HOME/curl.called\"\nexit 99\n").unwrap();
    fs::set_permissions(&curl, fs::Permissions::from_mode(0o755)).unwrap();
    for args in [
        &["--json", "upgrade"][..],
        &["--json", "upgrade", "--check"],
        &["--json", "__auto-upgrade"],
        &["--json", "__update-check"],
    ] {
        let result = run(&home, args);
        assert_eq!(result.status.code(), Some(2), "{args:?}: {result:?}");
        let reply: Value = serde_json::from_slice(&result.stdout).unwrap();
        assert_eq!(reply["success"], false);
        assert_eq!(reply["type"], "fork_disabled");
    }
    assert!(run(&home, &["--version"]).status.success());
    assert!(run(&home, &["--json", "site", "list"]).status.success());
    let sources = run(&home, &["--json", "site", "sources"]);
    assert!(sources.status.success());
    let sources: Value = serde_json::from_slice(&sources.stdout).unwrap();
    assert_eq!(sources["defaultSources"], serde_json::json!([]));
    let update = run(&home, &["--json", "site", "update"]);
    assert!(!update.status.success());
    let update: Value = serde_json::from_slice(&update.stdout).unwrap();
    assert!(update["error"].as_str().unwrap().contains("fork_disabled:"));
    assert!(!home.path().join("curl.called").exists());
}

#[test]
fn project_config_requires_an_explicit_flag() {
    let home = tempfile::tempdir().unwrap();
    fs::write(home.path().join("chrome-use.json"), "{").unwrap();
    let implicit = run(&home, &["--json", "site", "list"]);
    assert!(implicit.status.success(), "{implicit:?}");
    assert!(String::from_utf8_lossy(&implicit.stderr).contains("is ignored"));
    let explicit = run(
        &home,
        &["--config", "chrome-use.json", "--json", "site", "list"],
    );
    assert!(!explicit.status.success(), "{explicit:?}");
}
