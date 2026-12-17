/** 設定（すべてブラウザの localStorage のみに保存） */
import { useSyncExternalStore } from 'react';
import { lsKey } from './ns';

/** 既定のアプリ名プレフィックス（フォーク時はビルド環境変数 VITE_DEFAULT_OPAC_PREFIX で変更） */
export const DEFAULT_OPAC_PREFIX = import.meta.env.VITE_DEFAULT_OPAC_PREFIX?.trim() || 'My';

export interface Settings {
  locations: string[];
  proxyUrl: string;
  ciniiAppId: string;
  googleBooksApiKey: string;
  defaultView: 'list' | 'grid' | 'series';
  /** 連携中の .sqlite ファイルへ、編集のたびに自動で上書き保存する */
  autoSaveToFile: boolean;
  /** アプリ名「〇〇-OPAC」の〇〇部分 */
  appNamePrefix: string;
  /** true のとき appNameCustom を名称全文として使う */
  appNameUseCustom: boolean;
  appNameCustom: string;
  /** Googleドライブ同期に使う OAuth クライアントID（空ならビルド時の VITE_GOOGLE_CLIENT_ID） */
  googleClientId: string;
  /** Googleドライブ同期：編集のたびに自動で同期する */
  driveAutoSync: boolean;
}

const KEY = lsKey('settings');

const DEFAULTS: Settings = {
  locations: ['自宅本棚A', '自宅本棚B', '研究室', '書庫（段ボール）'],
  proxyUrl: '',
  ciniiAppId: '',
  googleBooksApiKey: '',
  defaultView: 'list',
  autoSaveToFile: false,
  appNamePrefix: DEFAULT_OPAC_PREFIX,
  appNameUseCustom: false,
  appNameCustom: '',
  googleClientId: '',
  driveAutoSync: true,
};

let current: Settings = load();
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** 連続登録モードで引き継ぐ前回値 */
export interface CarryOver {
  acquired_date: string | null;
  acquired_from: string | null;
  location: string | null;
  acquisition_type: string | null;
}

const CARRY_KEY = lsKey('carry');

export function loadCarryOver(): CarryOver | null {
  try {
    const raw = localStorage.getItem(CARRY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveCarryOver(c: CarryOver) {
  localStorage.setItem(CARRY_KEY, JSON.stringify(c));
}
