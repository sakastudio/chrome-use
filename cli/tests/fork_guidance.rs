use regex_lite::Regex;
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_chrome-use");
const GUIDE: &str = "docs/fork/README.md";

fn reject_upstream(text: &str, source: &str) {
    let forbidden = Regex::new(concat!(
        r"(?i)(?:",
        r"install\.(?:sh|ps1)\b|upgrade-use-family\.sh\b|",
        r"npx\s+(?:(?:-y|--yes)\s+)?(?:skills\s+(?:add|update)|chrome-use)\b|",
        r"chrome-use\s+upgrade\b|",
        r"(?:npm|pnpm|brew|cargo)\s+(?:install|update|upgrade)\s+(?:-\S+\s+)*(?:[\w/-]+/)?chrome-use\b|",
        r#"runCommand\("npx",\s*\["chrome-use"|"#,
        r"chromewebstore\.google\.com/detail/chrome-use|",
        r"github\.com/leeguooooo/chrome-use/releases",
        r")"
    ))
    .unwrap();
    if let Some(found) = forbidden.find(text) {
        panic!(
            "{source} advertises an upstream or disabled installer: {}",
            found.as_str()
        );
    }
}

fn check_tree(dir: &Path) {
    for item in fs::read_dir(dir).unwrap() {
        let item = item.unwrap();
        let path = item.path();
        if item.file_type().unwrap().is_dir() {
            check_tree(&path);
        } else {
            reject_upstream(
                &fs::read_to_string(&path).unwrap(),
                &path.display().to_string(),
            );
        }
    }
}

#[test]
fn all_embedded_guide_sources_follow_the_fork() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    for dir in ["skills", "skill-data"] {
        check_tree(&root.join(dir));
    }
}

fn isolated_cli(home: &Path, binary: &Path) -> Command {
    let mut cmd = Command::new(binary);
    cmd.env_clear()
        .env("HOME", home)
        .env("USERPROFILE", home)
        .env("TMPDIR", home)
        .env("LOCALAPPDATA", home)
        .env("NO_COLOR", "1")
        .current_dir(home);
    cmd
}

#[test]
fn installed_binary_serves_safe_guides_and_help() {
    let home = tempfile::tempdir().unwrap();
    let bin_dir = home.path().join("bin");
    fs::create_dir(&bin_dir).unwrap();
    let binary = bin_dir.join(Path::new(BIN).file_name().unwrap());
    fs::copy(BIN, &binary).unwrap();

    // An unrelated installed or checked-out skill must not shadow the fork's
    // own copy. This looks like an upstream package beside the executable.
    for dir in ["skills/chrome-use", "skill-data/core"] {
        let dir = home.path().join(dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("SKILL.md"),
            "---\nname: core\ndescription: shadow\n---\n\nchrome-use upgrade\n",
        )
        .unwrap();
    }
    for args in [
        &["skills", "get", "core"][..],
        &["skills", "get", "core", "--full"],
        &["skills", "get", "core/installation"],
        &["skills", "get", "chrome-use"],
        &["skills", "get", "real-chrome"],
        &["--help"],
        &["status", "--help"],
        &["doctor", "--help"],
        &["site", "--help"],
        &["skills", "--help"],
    ] {
        let output = isolated_cli(home.path(), &binary)
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success(), "{args:?}: {output:?}");
        let stdout = String::from_utf8(output.stdout).unwrap();
        let stderr = String::from_utf8(output.stderr).unwrap();
        assert!(!stdout.trim().is_empty(), "{args:?}");
        reject_upstream(&stdout, &format!("{args:?} stdout"));
        reject_upstream(&stderr, &format!("{args:?} stderr"));
        if args.contains(&"core/installation") || args == ["skills", "get", "chrome-use"] {
            assert!(stdout.contains(GUIDE), "{args:?}: {stdout}");
        }
    }
}

#[test]
fn shipped_binary_omits_upstream_install_scripts() {
    let bytes = fs::read(BIN).unwrap();
    for script in [
        b"install.sh".as_slice(),
        b"install.ps1",
        b"upgrade-use-family.sh",
    ] {
        assert!(
            !bytes.windows(script.len()).any(|window| window == script),
            "release payload contains {}",
            String::from_utf8_lossy(script)
        );
    }
}

#[test]
fn inherited_panel_environment_cannot_expose_mcp_panel_tools() {
    let home = tempfile::tempdir().unwrap();
    let mut process = isolated_cli(home.path(), Path::new(BIN))
        .args(["mcp", "--tools", "all"])
        .env("CHROME_USE_PANEL_PROFILE", "fixture")
        .env(
            "CHROME_USE_PANEL_CONVERSATION",
            "7d444840-9dc0-41a2-9fb3-1d5b5d3b6c2e",
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = process.stdin.take().unwrap();
    writeln!(stdin, r#"{{"jsonrpc":"2.0","id":1,"method":"tools/list"}}"#).unwrap();
    writeln!(stdin, r#"{{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{{"name":"chrome_use_schedules","arguments":{{"action":"list"}}}}}}"#).unwrap();
    drop(stdin);
    let out = process.wait_with_output().unwrap();
    assert!(out.status.success(), "{out:?}");
    let response: Vec<Value> = String::from_utf8(out.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let tools = response[0]["result"]["tools"].as_array().unwrap();
    assert!(tools.iter().any(|tool| tool["name"] == "chrome_use_open"));
    assert!(!tools.iter().any(|tool| {
        [
            "chrome_use_schedules",
            "chrome_use_skills",
            "chrome_use_task",
        ]
        .contains(&tool["name"].as_str().unwrap())
    }));
    assert!(response[1]["error"]["message"]
        .as_str()
        .unwrap()
        .contains("Unknown tool"));
}
