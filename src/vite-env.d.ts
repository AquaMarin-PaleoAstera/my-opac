/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  /** アプリ名「〇〇-OPAC」の既定プレフィックス（未設定・空なら "My"） */
  readonly VITE_DEFAULT_OPAC_PREFIX?: string;
  /** 公開パス（Cloudflare Pages: "/"、GitHub Pages: "/<repo>/"、未設定: "./"） */
  readonly VITE_BASE_PATH?: string;
  /** Googleドライブ同期用の OAuth クライアントID（未設定なら同期機能は「準備中」と表示） */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** package.json の version（vite.config.ts の define で埋め込み） */
declare const __APP_VERSION__: string;