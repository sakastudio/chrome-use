//! Mobile and panel service commands must fail before starting any server.
use serde_json::Value;
use std::process::Command;

#[test]
fn mobile_and_panel_services_are_disabled() {
    let home = tempfile::tempdir().unwrap();
    for args in [
        &["--json", "mobile", "serve"][..],
        &["--json", "__panel-service"],
        &["--json", "inspect", "link"],
    ] {
        let result = Command::new(env!("CARGO_BIN_EXE_chrome-use"))
            .args(args)
            .env_clear()
            .env("HOME", home.path())
            .output()
            .unwrap();
        assert_eq!(result.status.code(), Some(2), "{result:?}");
        let reply: Value = serde_json::from_slice(&result.stdout).unwrap();
        assert_eq!(reply["type"], "fork_disabled");
        assert_eq!(reply["success"], false);
    }
    assert!(home.path().read_dir().unwrap().next().is_none());
}
