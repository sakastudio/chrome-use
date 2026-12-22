//! この fork で止めた機能と、呼ばれたときに返す理由。
//!
//! 環境変数や設定では戻せない。止めた理由と残るリスクは docs/fork/README.md。
//! 断るときは必ず `fork_disabled:` で始まる理由を返し、成功したようには見せない。

use serde_json::{json, Value};

/// 導入・更新・止めた機能の説明。上流のストアページや install.sh へは案内しない。
pub const GUIDE_URL: &str =
    "https://github.com/sakastudio/chrome-use/blob/hardened/docs/fork/README.md";

pub const UPDATE: &str = "fork_disabled: この fork は CLI の更新確認・自動更新・`upgrade` を行いません。上流の差分を読んで取り込み、scripts/fork/install-cli.sh で入れ替えてください (docs/fork/README.md)";
pub const PANEL: &str = "fork_disabled: この fork ではサイドパネル（拡張・スマホからのエージェント起動、Inspect & Ask の受付）を止めています (docs/fork/README.md)";
pub const DASHBOARD: &str = "fork_disabled: この fork では dashboard を止めています。Web ページから localhost 経由で CLI を実行できるためです (docs/fork/README.md)";
pub const REPORT: &str = "fork_disabled: この fork では `report` を止めています。失敗の内容が上流の公開 GitHub へ検索・投稿されるためです (docs/fork/README.md)";
pub const OPENCLI: &str = "fork_disabled: この fork では OpenCLI（npm から取得する第三者の Node コード）を止めています (docs/fork/README.md)";
pub const STORE: &str = "fork_disabled: この fork はストア版の拡張を入れません。scripts/fork/export-extension.mjs で書き出したフォルダを chrome://extensions の「パッケージ化されていない拡張機能を読み込む」で追加してください (docs/fork/README.md)";
pub const SITES: &str = "fork_disabled: この fork は外部のサイトアダプターを既定では取得しません。中身を読んだ手元のフォルダを `chrome-use site add <フォルダ>` で登録してから `chrome-use site update` を実行してください (docs/fork/README.md)";

/// 止めたコマンドなら理由を返す。`clean` はグローバルフラグを除いた引数。
pub fn stopped_command(clean: &[String]) -> Option<&'static str> {
    let word = |i: usize| clean.get(i).map(String::as_str);
    match (word(0)?, word(1)) {
        ("upgrade" | "__update-check" | "__auto-upgrade", _) => Some(UPDATE),
        ("mobile" | "__panel-service", _) => Some(PANEL),
        ("inspect", _) => Some(PANEL),
        ("dashboard", _) => Some(DASHBOARD),
        ("report", _) => Some(REPORT),
        ("extension", Some("install")) if clean.iter().any(|a| a == "--all-profiles") => {
            Some(STORE)
        }
        ("site", Some("add")) if clean.iter().any(|a| a == "--trust-node-code") => Some(OPENCLI),
        _ => None,
    }
}

/// 断りの JSON 応答。
pub fn refusal(reason: &str) -> Value {
    json!({ "success": false, "error": reason, "type": "fork_disabled" })
}

/// 理由を出して終了コード 2 を返す。
pub fn refuse(reason: &str, json_out: bool) -> i32 {
    if json_out {
        println!("{}", refusal(reason));
    } else {
        eprintln!("{} {reason}", crate::color::error_indicator());
    }
    2
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stopped(command: &str) -> Option<&'static str> {
        let words: Vec<String> = command.split_whitespace().map(String::from).collect();
        stopped_command(&words)
    }

    #[test]
    fn stopped_commands_name_their_reason() {
        for (command, reason) in [
            ("upgrade", UPDATE),
            ("upgrade --check", UPDATE),
            ("__update-check", UPDATE),
            ("__auto-upgrade", UPDATE),
            ("__panel-service serve", PANEL),
            ("mobile serve", PANEL),
            ("inspect link http://localhost:5173/", PANEL),
            ("dashboard", DASHBOARD),
            ("dashboard start", DASHBOARD),
            ("report --submit --yes", REPORT),
            ("extension install --all-profiles", STORE),
            ("site add owner/repo --trust-node-code", OPENCLI),
        ] {
            assert_eq!(stopped(command), Some(reason), "{command}");
        }
    }

    #[test]
    fn everyday_commands_are_not_stopped() {
        for command in [
            "",
            "open https://example.com",
            "snapshot",
            "session stop work",
            "extension install --no-profile",
            "extension status",
            "site list",
            "site update",
            "site add /tmp/my-sites",
            "stream enable",
        ] {
            assert_eq!(stopped(command), None, "{command}");
        }
    }

    #[test]
    fn a_refusal_is_never_a_success() {
        for reason in [UPDATE, PANEL, DASHBOARD, REPORT, OPENCLI, STORE, SITES] {
            assert!(reason.starts_with("fork_disabled: "), "{reason}");
            assert!(reason.contains("docs/fork/README.md"), "{reason}");
            let reply = refusal(reason);
            assert_eq!(reply["success"], false);
            assert_eq!(reply["error"], reason);
        }
        assert_eq!(refuse(UPDATE, false), 2);
    }
}
