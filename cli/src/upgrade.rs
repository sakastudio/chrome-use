//! fork: 更新の通信と実行をすべて外した版。上流の `upgrade.rs` は 1 日 1 回 GitHub へ
//! 新版を問い合わせ、見つかると `curl …/install.sh | sh` を背景で実行していた。
//! ここに残すのは、版の比較と「実行中の host より新しい実行ファイルが置かれたか」の
//! 判定だけ。上流の取り込みでこのファイルが衝突したら、必ず fork 側を採る。

use std::path::Path;
use std::process::{Command, Stdio};

const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Set by the native-messaging host for itself and its children, which all
/// carry Chrome's process quarantine. launchd jobs do not inherit it.
pub const UNDER_CHROME_ENV: &str = "CHROME_USE_UNDER_CHROME";

/// Parse a dotted version (`1.2.1`, `v1.2.1`, `1.2.1-rc.3`) into its
/// `(major, minor, patch)` core plus the pre-release part (build metadata
/// after `+` is ignored, as semver says).
/// `(major, minor, patch)` plus the optional pre-release identifiers.
type ParsedVersion<'a> = ((u64, u64, u64), Option<&'a str>);

fn parse_version(v: &str) -> Option<ParsedVersion<'_>> {
    let v = v.trim().trim_start_matches('v');
    let v = v.split('+').next().unwrap_or(v);
    let (core, pre) = match v.split_once('-') {
        Some((core, pre)) => (core, Some(pre).filter(|p| !p.is_empty())),
        None => (v, None),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some(((major, minor, patch), pre))
}

/// Semver pre-release precedence: a release outranks any pre-release of the
/// same core; identifiers compare numerically when both are numeric, numeric
/// ranks below alphanumeric, and a longer list wins a shared prefix.
fn cmp_prerelease(a: Option<&str>, b: Option<&str>) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    match (a, b) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a), Some(b)) => {
            let mut ai = a.split('.');
            let mut bi = b.split('.');
            loop {
                match (ai.next(), bi.next()) {
                    (None, None) => return Ordering::Equal,
                    (None, Some(_)) => return Ordering::Less,
                    (Some(_), None) => return Ordering::Greater,
                    (Some(x), Some(y)) => {
                        let ord = match (x.parse::<u64>(), y.parse::<u64>()) {
                            (Ok(x), Ok(y)) => x.cmp(&y),
                            (Ok(_), Err(_)) => Ordering::Less,
                            (Err(_), Ok(_)) => Ordering::Greater,
                            (Err(_), Err(_)) => x.cmp(y),
                        };
                        if ord != Ordering::Equal {
                            return ord;
                        }
                    }
                }
            }
        }
    }
}

fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some((l, lp)), Some((c, cp))) => {
            l > c || (l == c && cmp_prerelease(lp, cp) == std::cmp::Ordering::Greater)
        }
        _ => false,
    }
}

/// Public semver-ish comparison (`latest` strictly newer than `current`), so
/// `doctor` can flag a stale extension/CLI without re-implementing parsing.
pub fn version_is_newer(latest: &str, current: &str) -> bool {
    is_newer(latest, current)
}

/// What the native-messaging host tells the extension about this CLI, in its
/// `pong`. No release is looked up and nothing can be upgraded from there, so
/// `latest` is always null; `onDisk` lets the extension reconnect to a binary
/// the user replaced by hand while this host process is still the old one.
pub fn host_report(on_disk: Option<String>) -> serde_json::Value {
    serde_json::json!({
        "version": CURRENT_VERSION,
        "latest": null,
        "onDisk": on_disk,
        "autoUpgrade": false,
        "selfUpgrade": "disabled",
        "lastAutoUpgrade": null,
    })
}

/// The version of the binary now at the running executable's path, which the
/// user may have replaced. Spawns it, so callers cache it.
pub fn on_disk_version() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    installed_version(Some(&exe))
}

fn installed_version(exe: Option<&Path>) -> Option<String> {
    let out = Command::new(exe?)
        .arg("--version")
        .env("CHROME_USE_NO_UPDATE_CHECK", "1")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison() {
        assert!(is_newer("1.5.144", "1.5.143"));
        assert!(is_newer("v1.6.0", "1.5.143"));
        assert!(is_newer("2.0.0", "1.99.99"));
        assert!(is_newer("1.5.10", "1.5.9"), "numeric, not lexical");
        assert!(!is_newer("1.5.143", "1.5.143"));
        assert!(!is_newer("1.5.142", "1.5.143"));
        assert!(!is_newer("1.5.143-rc.1", "1.5.143"));
        assert!(!is_newer("", "1.5.143"));
        assert!(!is_newer("garbage", "1.5.143"));
        assert!(is_newer("0.10.0", "0.9.0"));
        assert!(!is_newer("0.9.0", "0.10.0"));
        // semver pre-release precedence
        assert!(is_newer("1.5.143", "1.5.143-rc.1"), "release beats its rc");
        assert!(is_newer("1.5.143-rc.2", "1.5.143-rc.1"));
        assert!(is_newer("1.5.143-rc.10", "1.5.143-rc.9"), "numeric ids");
        assert!(is_newer("1.5.143-beta", "1.5.143-alpha"));
        assert!(is_newer("1.5.143-alpha.1", "1.5.143-alpha"));
        assert!(is_newer("1.5.143-rc", "1.5.143-1"), "alnum above numeric");
        assert!(is_newer("1.5.144-rc.1", "1.5.143"));
        assert!(
            !is_newer("1.5.143+build.5", "1.5.143"),
            "build metadata ignored"
        );
    }

    #[test]
    fn the_host_report_offers_no_upgrade() {
        let report = host_report(Some("9.9.9".into()));
        assert_eq!(report["version"], CURRENT_VERSION);
        assert_eq!(report["onDisk"], "9.9.9");
        assert_eq!(report["autoUpgrade"], false);
        assert_eq!(report["selfUpgrade"], "disabled");
        assert!(report["latest"].is_null() && report["lastAutoUpgrade"].is_null());
    }

    /// 上流の取り込みで、更新の取得や実行が戻っていないこと。
    #[test]
    fn this_file_fetches_and_runs_nothing_but_the_installed_binary() {
        let code = include_str!("upgrade.rs").split("#[cfg(test)]").next().unwrap();
        let code: String = code.lines().filter(|l| !l.starts_with("//")).collect();
        for word in ["http", "curl", "install.sh", "reqwest", "Command::new(\""] {
            assert!(!code.contains(word), "{word}");
        }
    }
}
