import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

/**
 * 公開先ごとの設定は環境変数で切り替える（.env / CI の環境変数）
 *   VITE_BASE_PATH            Cloudflare Pages: "/"  GitHub Pages: "/<リポジトリ名>/"  未設定: "./"（どこでも動く相対パス）
 *   VITE_DEFAULT_OPAC_PREFIX  アプリ名「〇〇-OPAC」の既定の〇〇（未設定・空なら "My"）
 */
function normalizeBase(v: string | undefined): string {
  const s = (v ?? '').trim();
  if (!s || s === '.' || s === './') return './';
  return `/${s.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
}

const DESCRIPTION = '書籍・学会誌・図録・同人誌をまとめて管理する、ローカルファーストの個人向け蔵書目録（OPAC）';

/** index.html の %APP_NAME% / %APP_DESCRIPTION% を置換 */
function htmlVars(vars: Record<string, string>): Plugin {
  return {
    name: 'opac-html-vars',
    transformIndexHtml: (html) => html.replace(/%(APP_NAME|APP_DESCRIPTION)%/g, (_, k: string) => vars[k] ?? ''),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const base = normalizeBase(env.VITE_BASE_PATH);
  const prefix = env.VITE_DEFAULT_OPAC_PREFIX?.trim() || 'My';
  const appName = `${prefix}-OPAC`;
  // マニフェストの start_url / scope は base と揃える（相対 base のときはマニフェストからの相対）
  const scope = base;

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [
      react(),
      tailwindcss(),
      htmlVars({ APP_NAME: appName, APP_DESCRIPTION: DESCRIPTION }),
      VitePWA({
        // 更新は利用者の操作で適用する（画面下部の「更新」トースト。src/components/UpdatePrompt.tsx）
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          id: scope,
          name: appName,
          short_name: appName,
          description: DESCRIPTION,
          lang: 'ja',
          dir: 'ltr',
          start_url: scope,
          scope,
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'any',
          background_color: '#f8fafc',
          theme_color: '#10223a',
          categories: ['books', 'education', 'productivity', 'utilities'],
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,wasm,webmanifest}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: 'index.html',
          // プライバシーポリシー・利用規約は独立したページとして表示する（アプリ本体に差し替えない）
          navigateFallbackDenylist: [/\/(privacy|terms)\.html$/],
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],
    worker: {
      format: 'es',
    },
    optimizeDeps: {
      // sqlite3.wasm を import.meta.url から解決させるため事前バンドルしない
      exclude: ['@sqlite.org/sqlite-wasm'],
    },
    build: {
      target: 'es2022',
    },
  };
});
