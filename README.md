# My-OPAC — 個人用蔵書管理アプリ（PWA）

書籍・学会誌・展示図録・同人誌・抜刷を、1つの SQLite ファイルでまとめて管理する、ローカルファーストの個人向け蔵書目録（OPAC）です。
ブラウザだけで動き、PC・スマホにアプリとしてインストールできます。アプリ名「〇〇-OPAC」の〇〇は自由に変えられます。

- **サーバー不要・アカウント不要**：データはあなたの端末（または選んだファイル）にだけ保存されます
- **オフライン対応**：一度開けば電波のない書庫や古書店でも使えます
- **データはただの SQLite**：アプリが無くなっても、DB Browser for SQLite などで開けます

## 主な機能

| 分類 | 内容 |
| --- | --- |
| 登録 | カメラでバーコード（ISBN・雑誌JAN）読み取り、ISBN 入力で書誌自動取得（和書・洋書）、書名・著者・出版者でのキーワード検索（openBD・国立国会図書館サーチ・Open Library・Google Books、APIキー不要）、手入力、連続登録モード |
| 資料種別 | 一般書籍 / 学会誌・雑誌（巻号）/ 展示図録（会期）/ 同人誌（イベント）/ 抜刷 / その他、カスタム項目 |
| 検索・閲覧 | 全項目の日本語横断検索（FTS5 trigram）、種別・状態・配架場所・タグ絞り込み、リスト／書影／シリーズ表示 |
| 感想・メモ | 本の詳細画面で、「編集」を開かずに「感想・内容メモ」と「メモ（管理メモ）」をその場で入力・保存（Ctrl+Enterで保存）。感想の語句でも蔵書を検索可能 |
| 読書記録 | 図書館などで借りて読んだ本を、蔵書とは別枠（同じ .sqlite 内の別テーブル）で記録。借用中・読了の管理、収蔵館・返却期限（近づくと警告）、5段階評価、感想、タグ、バーコード／ISBN／キーワードでの自動入力、蔵書へのコピー登録、Excel / CSV / JSON 書き出し |
| 共有・出力 | 項目を選んで Excel（.xlsx）/ CSV / 印刷・PDF / SNS 向け画像（PNG・JPEG）。金額・メモ・感想を隠す公開用プリセット付き |
| 取り込み | Excel（.xlsx）・CSV（UTF-8 / Shift_JIS）から蔵書・読書記録を一括取り込み。見出しの表記ゆれを自動で対応づけ、取り込み前に件数・内容を確認。登録済みのものは「飛ばす／上書き更新／追加」を選べる |
| 保存・同期 | 端末内に自動保存（OPFS）、Googleドライブとの自動同期（任意・Googleログイン）、データベースファイル（.sqlite形式）への保存（PCは自動上書き、スマホは共有メニューから書き出し） |
| 管理 | 統計（種別・年・月別の冊数と金額）、ISBN/NCID 重複チェック、アプリ名カスタマイズ |

## アプリとしてインストールする

| 端末 | 手順 |
| --- | --- |
| PC（Chrome / Edge） | アドレスバー右端の「インストール」アイコン、またはメニュー →「アプリをインストール」 |
| iPhone / iPad（Safari） | 共有ボタン →「ホーム画面に追加」（アイコン名はこの画面で自由に変更可） |
| Android（Chrome） | メニュー（⋮）→「アプリをインストール」または「ホーム画面に追加」 |

新しいバージョンが公開されると、画面下部に「新しいバージョンが利用可能です［更新］」と表示されます。

## データの保存とバックアップ

登録・編集した内容は **端末の中（ブラウザ内：OPFS / IndexedDB）に自動保存** されます。同じ端末で使うだけなら操作は不要です。端末の故障・機種変更・ブラウザのデータ削除に備えたバックアップや、複数端末での利用には次の2つの方法があります。画面上部の保存状態の表示（例：`💾 この端末に保存中`）を押すと設定が開きます。アプリ内の「使い方」ページにも詳しい説明があります。

| 方法 | 内容 |
| --- | --- |
| ☁️ **Googleドライブと同期**（任意） | 「Googleログインで連携」を押すと、利用者自身のGoogleドライブにデータベースファイルを1つ作り、編集のたびに自動保存・起動時に最新版を読み込みます。スマホとPCで同じデータを使えます。権限は `drive.file`（このアプリが作ったファイルのみ）。公開者が OAuth クライアントIDを設定している場合に使えます（下記）。 |
| 📄 **ファイルに保存** | データベースファイル（.sqlite形式）に保存します。PC（Chrome / Edge）では保存先ファイルを作って自動上書き保存、スマホ・Safari・Firefox では共有メニューから手動で書き出し・読み込みします。 |

- iPhone では「ホーム画面に追加」して使ってください（Safari で開いたままだと、しばらく使わないとデータが消されることがあります）。
- データベースファイルは標準の SQLite 形式です。アプリ更新時はデータ形式が自動で移行され（`PRAGMA user_version` 管理）、古い形式のファイルもそのまま開けます。

### Googleドライブ同期を有効にする（公開者向け）

1. [Google Cloud Console](https://console.cloud.google.com/) でプロジェクトを作成し、「APIとサービス → ライブラリ」で **Google Drive API** を有効にする。
2. 「Google Auth Platform」（OAuth 同意画面）でアプリ名・サポートメールを設定、対象は「外部」。「データアクセス」にスコープ `https://www.googleapis.com/auth/drive.file` を追加。
3. 「クライアント」→ 種類「ウェブ アプリケーション」で作成。
   - 承認済みの JavaScript 生成元：`https://<user>.github.io`（ローカル確認用に `http://localhost:5173` なども）
   - 承認済みのリダイレクト URI：`https://<user>.github.io/<repo>/`（ポップアップが使えない環境向け）
4. 発行されたクライアントIDを GitHub の Settings → Secrets and variables → Actions → **Variables** に `VITE_GOOGLE_CLIENT_ID` として登録し、再デプロイ。
5. OAuth 同意画面の公開ステータスを「本番環境」にする（「テスト」のままだとテストユーザーしか使えません）。`drive.file` は非機密スコープのため通常は審査不要です。

クライアントIDは秘密情報ではありません（公開ページに含まれます）。

## プライバシー

- 蔵書データ・設定は利用者の端末と、利用者が選んだ保存先（データベースファイル／自分のGoogleドライブ）にのみ保存され、開発者のサーバーへは一切送信されません。Googleドライブ同期はブラウザから利用者のドライブへ直接通信します。
- 書誌検索を行ったときだけ、その検索語（ISBN・キーワード）が公開の書誌 API（openBD / 国立国会図書館サーチ / Open Library / Google Books）へ送られます。
- アクセス解析・広告・トラッキングはありません。

## 開発

Node.js 20.19 以上（22 推奨）が必要です。

```bash
npm install
npm run dev        # 開発サーバー（http://localhost:5173）
npm run build      # 型チェック + 本番ビルド（dist/）
npm run preview    # ビルド結果を確認（http://localhost:4173）
npm run icons      # アイコン（public/）を再生成
```

スマホのカメラ読み取りは HTTPS または localhost でのみ動作します。

### 構成

```
src/
  db/          schema.ts（スキーマ・マイグレーション）worker.ts（SQLite WASM / OPFS）client.ts repo.ts sample.ts
  api/         書誌データ取得（openBD / NDLサーチ / Open Library / Google Books。BibSource を足すだけで追加可）
  lib/         appName（アプリ名）fileAccess（保存先連携）share/（Excel・画像・印刷出力）settings ns（内部ストレージ名）
  components/  pages/   画面
scripts/gen-icons.mjs   依存なしのアイコン生成
```

## 公開（デプロイ）

`dist/` は静的ファイルのみで、COOP/COEP ヘッダーも不要です。ルーティングはハッシュ方式のため、サーバー側のリダイレクト設定もいりません。

### Cloudflare Pages

1. Cloudflare ダッシュボード → Workers & Pages → Create → Pages → Git リポジトリを接続
2. ビルド設定：Framework preset `None`、Build command `npm run build`、Build output directory `dist`
3. 環境変数（任意）：`VITE_BASE_PATH=/`、`VITE_DEFAULT_OPAC_PREFIX=My`、`NODE_VERSION=22`

### GitHub Pages

1. リポジトリの Settings → Pages → Source を **GitHub Actions** にする
2. `main` に push すると `.github/workflows/deploy.yml` が自動でビルド・公開します（`https://<user>.github.io/<repo>/`）
3. 既定のアプリ名を変える場合は Settings → Secrets and variables → Actions → Variables に `VITE_DEFAULT_OPAC_PREFIX` を追加

## フォーク・カスタマイズ

| 変えたいもの | 場所 |
| --- | --- |
| 既定のアプリ名（〇〇-OPAC の〇〇） | 環境変数 `VITE_DEFAULT_OPAC_PREFIX`（`.env.example` を `.env` にコピー、または公開先の環境変数） |
| Googleドライブ同期 | 環境変数 `VITE_GOOGLE_CLIENT_ID`（上記「Googleドライブ同期を有効にする」） |
| 公開パス | 環境変数 `VITE_BASE_PATH`（`/` または `/<repo>/`。未設定なら相対パス） |
| プライバシーポリシー・利用規約 | `public/privacy.html`・`public/terms.html`（運営者名・URL・連絡先を自分のものに書き換える。Google OAuth の同意画面に登録するページ） |
| アイコン | `scripts/gen-icons.mjs` の図案を編集して `npm run icons` |
| テーマカラー | `src/index.css` の `--color-brand-*` と `vite.config.ts` の `theme_color` |
| DB スキーマ | `src/db/schema.ts` の `MIGRATIONS` の末尾に追加（既存の項目は書き換えない） |

> ⚠ `src/lib/ns.ts` の `STORAGE_NS` はブラウザ内データの保存場所を示す内部IDです。変更すると既存利用者のデータが読めなくなるため、アプリ名を変えるときも触らないでください。

利用者自身も、アプリ内の「データ」→「アプリ名カスタマイズ」でいつでも名前を変更できます。

## ライセンス

[MIT License](./LICENSE)

利用ライブラリ：SQLite（パブリックドメイン）/ @sqlite.org/sqlite-wasm（Apache-2.0）/ React（MIT）/ @zxing/library（Apache-2.0）/ @zxing/browser（MIT）/ write-excel-file（MIT）/ vite-plugin-pwa・Workbox（MIT）ほか。
