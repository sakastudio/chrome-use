<!-- 読者は自分の Mac で chrome-use を使う人。Chrome、CLI、Git、Cookie、localhost は説明なしで使う。 -->
# chrome-use fork の手動導入

この fork は、ログイン済みの Chrome を操作するための chrome-use を、自分で確認した版に固定して使うためのものです。拡張と CLI は手元で更新します。

## macOS で追加する

1. Chrome の拡張一覧でストア版を無効にします。管理ポリシーで無効にできない場合は、そのポリシーを設定した方法で解除します。
2. このリポジトリの `hardened` をチェックアウトし、下のコマンドを実行します。Node.js と Rust のツールチェーンが必要です。CLI は既定で `~/.local/bin/chrome-use` に入ります。
3. Chrome で `chrome://extensions` を開き、「デベロッパー モード」→「パッケージ化されていない拡張機能を読み込む」で `~/Applications/chrome-use-extension` を選びます。拡張名は **chrome-use fork (手動更新)** です。使うプロファイルごとに追加します。
4. `~/.local/bin/chrome-use browsers` で接続を確認します。ターミナルで `chrome-use` とだけ書く場合は `command -v chrome-use` でこのパスが選ばれるか確認できます。

```sh
node scripts/fork/export-extension.mjs
scripts/fork/install-cli.sh
"$HOME/.local/bin/chrome-use" extension install
```

専用のブラウザデータフォルダを使う場合は、登録時に `extension install --user-data-dir <絶対パス>` を渡せます。起動中の別ブラウザの自動検出を止めるには `CHROME_USE_NO_BROWSER_SCAN=1` を登録コマンドに付けます。

拡張の ID は `ciiljdlhdpfckdcfkphgmfalanpdejep` です。現用 CLI 1.5.123 でもこの ID で接続できます。自動更新やアダプター取得をコードで止めているのは fork の CLI です。

## 更新とロールバック

- 更新は、レビュー済みのコミットで書き出しと CLI 導入を再実行します。既存セッションを止め、拡張一覧の fork の行で「再読み込み」を押すと、置き換えた拡張と CLI で接続し直せます。
- CLI を一つ前に戻すには `scripts/fork/install-cli.sh --rollback` を実行します。導入先を `CHROME_USE_INSTALL_DIR` で変えた場合は同じ値を渡します。バックアップの無い初回導入を戻すときは、fork の拡張を無効にし、以前の CLI でホストを再登録します。
- 拡張を戻すには、戻したい Git コミットをチェックアウトして書き出し直し、拡張一覧でその行を再読み込みします。ストア版に戻す場合は以前の CLI でホストを登録し直してからストア版を有効にします。

## 上流から取り込む

`upstream` のリリースタグを手動で fetch し、前回取り込んだタグからの差分を読みます。拡張の manifest、依存の lockfile、ホストの許可 ID、外部通信やコード実行を増やす変更を確認してから取り込みます。拡張テストと CLI のテスト・release ビルドを行い、別 HOME・別 Chromium プロファイルで操作を確認してから手動で導入します。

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
