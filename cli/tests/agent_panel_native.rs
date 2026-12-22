//! The fork native host preserves message framing while refusing agent and update requests.
#![cfg(unix)]

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::process::{Command, Stdio};

#[test]
fn native_host_refuses_panel_and_upgrade_and_stays_connected() {
    let home = tempfile::tempdir().unwrap();
    let mut host = Command::new(env!("CARGO_BIN_EXE_chrome-use"))
        .arg("__nm-host")
        .env_clear()
        .env("HOME", home.path())
        .env("CHROME_USE_RELAY_DIR", home.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = host.stdin.take().unwrap();
    let mut output = host.stdout.take().unwrap();
    let send = |input: &mut std::process::ChildStdin, value: Value| {
        let bytes = serde_json::to_vec(&value).unwrap();
        input
            .write_all(&(bytes.len() as u32).to_ne_bytes())
            .unwrap();
        input.write_all(&bytes).unwrap();
    };
    for frame in [
        json!({"method":"agentPanel","operation":"send","requestId":"fixture"}),
        json!({"method":"upgradeCli"}),
        json!({"method":"ping"}),
    ] {
        send(&mut input, frame);
    }
    let read = |output: &mut std::process::ChildStdout| {
        let mut len = [0; 4];
        output.read_exact(&mut len).unwrap();
        let mut bytes = vec![0; u32::from_ne_bytes(len) as usize];
        output.read_exact(&mut bytes).unwrap();
        serde_json::from_slice::<Value>(&bytes).unwrap()
    };
    let panel = read(&mut output);
    let update = read(&mut output);
    let pong = read(&mut output);
    drop(input);
    assert!(host.wait().unwrap().success());
    assert_eq!(panel["method"], "agentPanelReply");
    assert_eq!(panel["requestId"], "fixture");
    assert!(panel["error"]
        .as_str()
        .unwrap()
        .starts_with("fork_disabled:"));
    assert_eq!(update["method"], "upgradeCliResult");
    assert_eq!(update["params"]["started"], false);
    assert!(update["params"]["error"]
        .as_str()
        .unwrap()
        .starts_with("fork_disabled:"));
    assert_eq!(pong["method"], "pong");
    assert_eq!(pong["params"]["cli"]["autoUpgrade"], false);
    assert_eq!(pong["params"]["cli"]["latest"], Value::Null);
}
