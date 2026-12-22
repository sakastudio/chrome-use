<!-- 読者は自分の Mac で chrome-use を使う人。Chrome、CLI、Git、Cookie、localhost は説明なしで使う。 -->
# chrome-use fork の手動導入

この fork は、ログイン済みの Chrome を操作するための chrome-use を、自分で確認した版に固定して使うためのものです。拡張と CLI は手元で更新します。

## macOS で追加する

1. `command -v chrome-use` で今の CLI の絶対パスを控えます。旧 CLI が導入先と重なる場合は、上書き前に別の場所へ実行ファイルをコピーし、その絶対パスも控えます。ホスト登録先を変えて使っている場合は、その設定も控えます。
2. 対象の Chrome を使う作業が終わってから、拡張一覧でストア版を無効にします。管理ポリシーで無効にできない場合は、ここで止めて管理者に対象のポリシーの解除を依頼します。
3. このリポジトリの `hardened` をチェックアウトし、リポジトリ直下で下のコマンドを実行します。Node.js と Rust のツールチェーンが必要です。CLI は既定で `~/.local/bin/chrome-use` に入ります。導入した Git のコミットを `git rev-parse HEAD` で控えます。
4. Chrome で `chrome://extensions` を開き、「デベロッパー モード」→「パッケージ化されていない拡張機能を読み込む」で `~/Applications/chrome-use-extension` を選びます。拡張名は **chrome-use fork (手動更新)** です。使うプロファイルごとに追加します。
5. `"$HOME/.local/bin/chrome-use" browsers` を実行し、対象のプロファイル名やアカウントで自分の行を探し、`RELAY LISTENER` が `yes (pairing unverified)` になっていることを確認します。続けて `"$HOME/.local/bin/chrome-use" --browser <プロファイル名> status` を実行し、`Extension relay: up` と、`Native host` の `live`・`installed` の版が、今回ビルドした `cli/target/release/chrome-use --version` の版と一致することを確認します。普段 `chrome-use` とだけ書く場合は、`command -v chrome-use` でも fork のパスになっていることを確認します。

```sh
node scripts/fork/export-extension.mjs &&
scripts/fork/install-cli.sh &&
"$HOME/.local/bin/chrome-use" extension install
```

CLI のガイドをエージェントに別途インストールして使っている場合は、エージェントを再開する前に、導入した fork の絶対パスで `skills install` を実行して案内を更新します。書き込む対象は利用中のエージェントのスキルディレクトリです。`skills get core` の既定は CLI に同梱された版です。

専用のブラウザデータフォルダを使う場合は、登録時に `extension install --user-data-dir <絶対パス>` を渡せます。起動中の別ブラウザの自動検出を止めるには `CHROME_USE_NO_BROWSER_SCAN=1` を登録コマンドに付けます。

拡張の ID は `ciiljdlhdpfckdcfkphgmfalanpdejep` です。現用 CLI 1.5.123 でもこの ID で接続できます。自動更新やアダプター取得をコードで止めているのは fork の CLI です。

## 更新する

対象の Chrome を使う作業が終わったら、今回使ったセッションを `chrome-use session stop <名前>` で終了します。今使っているコミットを控えてから、更新するコミットをチェックアウトして次を実行します。更新後のコミットも控えます。

```sh
node scripts/fork/export-extension.mjs &&
scripts/fork/install-cli.sh
```

CLI の絶対パスを変えた場合は、新しい CLI で `extension install` を実行してから進みます。拡張一覧の fork の行で「再読み込み」を押し、導入時と同じ手順で接続を確認します。

## 戻す

- **前の fork に戻す**。セッションを終了し、`scripts/fork/install-cli.sh --rollback` で CLI を一つ前に戻します。導入先を `CHROME_USE_INSTALL_DIR` で変えた場合は同じ値を渡します。CLI と同じコミットをチェックアウトし、`node scripts/fork/export-extension.mjs` で拡張を書き出し直します。拡張一覧の fork の行で「再読み込み」を押し、接続を確認します。
- **初回導入を取り消してストア版に戻す**。セッションを終了し、対象プロファイルの fork の拡張を無効にします。控えておいた旧 CLI の絶対パスで `extension install --no-profile --no-open` を実行してホストを登録します。旧 CLI で登録先を指定していた場合は同じ設定を使います。ストア版を有効にし、旧 CLI の `browsers` で対象プロファイルの接続を確認します。普段の `chrome-use` が旧 CLI を指すよう、必要なら PATH の順序を戻します。

## 上流から取り込む

`upstream` のリリースタグを手動で fetch し、前回取り込んだタグからの差分を読みます。拡張の manifest、依存の lockfile、ホストの許可 ID、外部通信やコード実行を増やす変更を確認してから取り込みます。拡張テストと CLI のテスト・release ビルドを行い、別 HOME・別 Chromium プロファイルで操作を確認してから手動で導入します。

取り込み時は `cargo test --release --manifest-path cli/Cargo.toml --test fork_guidance` と拡張テストを実行します。release バイナリで `skills get core` と `skills get core/installation` の出力を読み、手動導入手順を指していることを確認します。停止した更新処理に加え、CLI や拡張の案内から上流版を導入できるようになっていないかも確認します。

## 拡張の権限

| 権限 | 用途 |
| --- | --- |
| `debugger` | ページのスナップショット、クリック、入力、画面取得 |
| `tabs` / `tabGroups` | タブとの接続、セッションごとのタブ管理 |
| `nativeMessaging` | CLI と Chrome の間の接続 |
| `storage` | 設定、サイトごとの承認、セッションの記録 |
| `alarms` / `idle` | 再接続と使用していないタブの処理 |
| `webNavigation` | 移動やフレームの変化を検出 |
| `notifications` | サイト承認など利用者に判断が必要な操作の通知 |
| `identity` / `identity.email` | `ensure-chrome.sh` が使うプロファイルの照合 |
| `downloads` | 指示したダウンロードの進み具合と保存先の確認 |
| `scripting` / HTTP(S) の任意サイト権限 | 承認したサイトでスクリプトを実行し、操作するタブを表示 |

`sidePanel` と `activeTab` は、サイドパネルと Inspect の起動を廃止したため外しました。Inspect 用の `web_accessible_resources` とそのショートカットも外しました。拡張ページ自身の通信先は、拡張内に限定しています。サイト承認の設定と判定は引き続き使えます。

## CLI で止めた経路

- CLI・拡張の更新確認と更新、ストア版の自動案内・ポリシー導入、サイトアダプターの自動同期を止めました。ホスト登録では fork の拡張 ID だけを許可します。
- サイドパネルからのエージェント起動、スマホ連携、Inspect、ダッシュボード、上流へ失敗情報を送る `report`、npm 由来の OpenCLI を止めました。作業ディレクトリの `chrome-use.json` は、内容を確認して明示的に `--config` で指定した場合に読みます。
- localhost のネイティブ中継は、利用者専用のファイルに置くランダムな接続パスを必要とします。ブラウザが付ける `Origin` を持つ接続は拒否します。Cookie を含む状態ファイルは Unix で所有者だけが読める権限で書きます。
- アダプターを使うなら、確認済みのローカルフォルダを `chrome-use site add <フォルダ>` で指定し、`chrome-use site update` で取り込みます。明示した GitHub リポジトリや ZIP の取得は残っています。任意の ZIP URL に GitHub トークンは付けません。

## 残るリスク

- chrome-use はログイン済みページを操作でき、実行するコマンドやアダプターにページの内容が渡ります。同じ OS ユーザーで動くプロセスは、中継の接続ファイルやローカルの CLI にアクセスできます。拡張 ID は Chrome の登録キーで、同一ユーザーに対する秘密ではありません。
- `stream enable` と `AGENT_BROWSER_STREAM_PORT` で明示的に開始できる別の localhost サーバーには認証がありません。ブラウザの画面や入力を扱います。
- 明示した `cookies export` は Cookie を出力します。状態保存にも Cookie やページの保存データが入ります。権限を変更したのは新しく書いたファイルです。過去のファイルや、端末・エージェントのログへ出力した値は別途残ります。
- 過去に取り込んだアダプターはディスクに残ります。実行するときはコピー済みのコードも確認が必要です。GitHub のブランチ名や ZIP URL を指定して手動で取り込む場合、前回と同じ URL でも内容が変わることがあります。
- ページ自身の通信、指示したナビゲーション・ダウンロード・リモート CDP 接続、ブラウザ本体の通信は引き続き発生します。
