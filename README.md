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
| 共有・出力 | 項目を選んで Excel（.xlsx）/ CSV / 印刷・PDF / SNS 向け画像（PNG・JPEG）。金額やメモを隠す公開用プリセット付き |
| 保存・同期 | ブラウザ内自動保存（OPFS）、.sqlite ファイルへの上書き保存・自動保存（PC）、共有シートでのクラウド保存（スマホ） |
| 管理 | 統計（種別・年・月別の冊数と金額）、ISBN/NCID 重複チェック、アプリ名カスタマイズ |

## アプリとしてインストールする

| 端末 | 手順 |
| --- | --- |
| PC（Chrome / Edge） | アドレスバー右端の「インストール」アイコン、またはメニュー →「アプリをインストール」 |
| iPhone / iPad（Safari） | 共有ボタン →「ホーム画面に追加」（アイコン名はこの画面で自由に変更可） |
| Android（Chrome） | メニュー（⋮）→「アプリをインストール」または「ホーム画面に追加」 |

新しいバージョンが公開されると、画面下部に「新しいバージョンが利用可能です［更新］」と表示されます。

## データの保存とバックアップ

蔵書データは **ブラウザ内（OPFS / IndexedDB）に自動保存** されます。ただし、ブラウザのサイトデータ消去や端末の故障で失われるため、`.sqlite` ファイルへの保存をおすすめします。画面右上の保存状態バッジ（例：`ブラウザ内保存（未連携）`）を押すと設定画面が開きます。

- **PC（Chrome / Edge）**：「新しい .sqlite を作成して保存先にする」で Google Drive / OneDrive / Dropbox の同期フォルダ内に保存すると、以降は上書き保存（自動保存も可）するだけでクラウドに同期されます。次回起動時は「前回の保存先に再接続」を1回押すだけです。
- **スマホ・Safari・Firefox**：ブラウザの仕様上ファイルへの自動上書きはできません。「現在のDBを保存・クラウドへ送る」で共有シートから iCloud Drive / Google Drive へ保存し、別端末では「端末／クラウドから .sqlite を読み込む」で復元します。
- 書き出した `.sqlite` は標準の SQLite 形式です。アプリ更新時はデータ形式が自動で移行され（`PRAGMA user_version` 管理）、古い形式のファイルもそのまま開けます。

## プライバシー

- 蔵書データ・設定は利用者の端末、または利用者が選んだ保存先ファイルにのみ保存され、開発者のサーバーへは一切送信されません。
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
| 公開パス | 環境変数 `VITE_BASE_PATH`（`/` または `/<repo>/`。未設定なら相対パス） |
| アイコン | `scripts/gen-icons.mjs` の図案を編集して `npm run icons` |
| テーマカラー | `src/index.css` の `--color-brand-*` と `vite.config.ts` の `theme_color` |
| DB スキーマ | `src/db/schema.ts` の `MIGRATIONS` の末尾に追加（既存の項目は書き換えない） |

> ⚠ `src/lib/ns.ts` の `STORAGE_NS` はブラウザ内データの保存場所を示す内部IDです。変更すると既存利用者のデータが読めなくなるため、アプリ名を変えるときも触らないでください。

利用者自身も、アプリ内の「データ」→「アプリ名カスタマイズ」でいつでも名前を変更できます。

## ライセンス

[MIT License](./LICENSE)

利用ライブラリ：SQLite（パブリックドメイン）/ @sqlite.org/sqlite-wasm（Apache-2.0）/ React（MIT）/ @zxing/library（Apache-2.0）/ @zxing/browser（MIT）/ write-excel-file（MIT）/ vite-plugin-pwa・Workbox（MIT）ほか。
