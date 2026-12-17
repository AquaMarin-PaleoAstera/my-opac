/**
 * アプリ名（「〇〇-OPAC」）の管理。
 * 既定のプレフィックスはビルド時の環境変数 VITE_DEFAULT_OPAC_PREFIX（未設定・空なら "My"）。
 * 利用者は設定画面でプレフィックス、または名称全文を自由に変更できる（このブラウザの localStorage に保存）。
 */
import { useEffect } from 'react';
import { getSettings, useSettings, type Settings } from './settings';

export { DEFAULT_OPAC_PREFIX } from './settings';
export const APP_SUFFIX = 'OPAC';
export const APP_VERSION = __APP_VERSION__;

type NameSettings = Pick<Settings, 'appNamePrefix' | 'appNameCustom' | 'appNameUseCustom'>;

export function formatAppName(s: NameSettings): string {
  if (s.appNameUseCustom && s.appNameCustom.trim()) return s.appNameCustom.trim();
  const p = s.appNamePrefix.trim();
  return p ? `${p}-${APP_SUFFIX}` : APP_SUFFIX;
}

/** React 外（ファイル名・画像のクレジット等）から使う */
export function getAppName(): string {
  return formatAppName(getSettings());
}

export function useAppName(): string {
  return formatAppName(useSettings());
}

/** ダウンロードファイル名用（英数字以外は除去。日本語名のみなら "opac"） */
export function appSlug(name = getAppName()): string {
  const s = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'opac';
}

/** タブ名と、iOS の「ホーム画面に追加」で初期表示される名前を現在のアプリ名に同期する */
export function useDocumentTitleSync() {
  const name = useAppName();
  useEffect(() => {
    document.title = name;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'apple-mobile-web-app-title';
      document.head.appendChild(meta);
    }
    meta.content = name;
  }, [name]);
}
