/**
 * .sqlite ファイルの読み込み・保存。
 * - Chrome / Edge（デスクトップ）: File System Access API でファイルを直接開いて上書き保存
 *   （Google Drive / Dropbox / OneDrive / iCloud の同期フォルダ上のファイルもそのまま扱える）
 * - 非対応ブラウザ（スマホ・Safari・Firefox）: <input type=file> とダウンロード／共有シートに自動フォールバック
 */
import { useSyncExternalStore } from 'react';
import { exportDb, importDb, isDirty, markClean, onDbChange } from '../db/client';
import { getSettings } from './settings';
import { toast } from './hooks';
import { STORAGE_NS, lsKey } from './ns';
import { appSlug, getAppName } from './appName';

interface FsHandle {
  name: string;
  kind: 'file';
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: BufferSource | Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

type PickerWindow = Window & {
  showOpenFilePicker?: (opts: unknown) => Promise<FsHandle[]>;
  showSaveFilePicker?: (opts: unknown) => Promise<FsHandle>;
};

const w = window as PickerWindow;

export const supportsFsAccess = typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function';

const PICKER_TYPES = [
  {
    description: 'SQLite データベース',
    accept: { 'application/vnd.sqlite3': ['.sqlite', '.sqlite3', '.db'] },
  },
];

// ---------------------------------------------------------------- 状態（UI購読用）

/** none=未連携 / granted=書き込み可 / prompt=再接続（権限の再許可）が必要 / denied=拒否 */
export type FilePerm = 'none' | 'granted' | 'prompt' | 'denied';

export interface FileState {
  name: string | null;
  perm: FilePerm;
  /** 最後に .sqlite ファイルへ保存（上書き／ダウンロード／共有）した時刻 */
  lastSaved: number | null;
  /** 最後にデータを変更した時刻（ブラウザ内には変更ごとに自動保存される） */
  lastChange: number | null;
}

const LS_SAVED = lsKey('lastFileSave');
const LS_CHANGE = lsKey('lastChange');

function readTime(key: string): number | null {
  const n = Number(localStorage.getItem(key));
  return Number.isFinite(n) && n > 0 ? n : null;
}

let currentHandle: FsHandle | null = null;
let state: FileState = { name: null, perm: 'none', lastSaved: readTime(LS_SAVED), lastChange: readTime(LS_CHANGE) };
const stateListeners = new Set<() => void>();
const handleListeners = new Set<(name: string | null) => void>();

function setState(patch: Partial<FileState>) {
  const nameChanged = patch.name !== undefined && patch.name !== state.name;
  state = { ...state, ...patch };
  stateListeners.forEach((l) => l());
  if (nameChanged) handleListeners.forEach((l) => l(state.name));
}

export function useFileState(): FileState {
  return useSyncExternalStore(
    (cb) => {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    () => state,
  );
}

/** 最後にデータを変更した時刻（Googleドライブ同期の「この端末で変更があったか」の判定に使う） */
export function lastChangeTime(): number {
  return readTime(LS_CHANGE) ?? 0;
}

export function currentFileName(): string | null {
  return currentHandle?.name ?? null;
}

export function onFileHandleChange(cb: (name: string | null) => void) {
  handleListeners.add(cb);
  return () => {
    handleListeners.delete(cb);
  };
}

function stampSaved() {
  const t = Date.now();
  localStorage.setItem(LS_SAVED, String(t));
  setState({ lastSaved: t });
}

function setHandle(h: FsHandle | null) {
  currentHandle = h;
  void saveHandleToIdb(h);
  setState({ name: h?.name ?? null, perm: h ? 'granted' : 'none' });
}

// ハンドルを IndexedDB に保持して、次回起動時に「前回のファイルへ再接続」できるようにする
const HANDLE_DB = `${STORAGE_NS}-handles`;
function handleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(HANDLE_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function saveHandleToIdb(h: FsHandle | null) {
  if (!supportsFsAccess) return;
  try {
    const db = await handleDb();
    const tx = db.transaction('h', 'readwrite');
    if (h) tx.objectStore('h').put(h, 'current');
    else tx.objectStore('h').delete('current');
  } catch {
    /* ignore */
  }
}

async function queryPerm(h: FsHandle): Promise<FilePerm> {
  if (!h.queryPermission) return 'granted';
  try {
    return (await h.queryPermission({ mode: 'readwrite' })) as FilePerm;
  } catch {
    return 'prompt';
  }
}

export async function restoreHandle(): Promise<void> {
  if (!supportsFsAccess) return;
  try {
    const db = await handleDb();
    const h = await new Promise<FsHandle | undefined>((resolve) => {
      const r = db.transaction('h').objectStore('h').get('current');
      r.onsuccess = () => resolve(r.result as FsHandle | undefined);
      r.onerror = () => resolve(undefined);
    });
    if (h) {
      currentHandle = h;
      setState({ name: h.name, perm: await queryPerm(h) });
    }
  } catch {
    /* ignore */
  }
}

async function ensurePermission(h: FsHandle, mode: 'read' | 'readwrite'): Promise<boolean> {
  if (!h.queryPermission || !h.requestPermission) return true;
  if ((await h.queryPermission({ mode })) === 'granted') return true;
  return (await h.requestPermission({ mode })) === 'granted';
}

/** 前回の保存先ファイルへ再接続（権限の再許可）。クリック等のユーザー操作内で呼ぶこと */
export async function reconnectHandle(): Promise<boolean> {
  if (!currentHandle) return false;
  const ok = await ensurePermission(currentHandle, 'readwrite');
  setState({ perm: ok ? 'granted' : await queryPerm(currentHandle) });
  return ok;
}

function isAbort(e: unknown) {
  return e instanceof DOMException && e.name === 'AbortError';
}

/** File System Access API でファイルを開く。キャンセル時は false */
export async function openWithPicker(): Promise<boolean> {
  try {
    const [h] = await w.showOpenFilePicker!({ types: PICKER_TYPES, excludeAcceptAllOption: false, multiple: false });
    const file = await h.getFile();
    await importDb(new Uint8Array(await file.arrayBuffer()));
    setHandle(h);
    markClean();
    return true;
  } catch (e) {
    if (isAbort(e)) return false;
    throw e;
  }
}

/** <input type=file> 経由で選ばれたファイルを読み込む（フォールバック） */
export async function openFromFile(file: File): Promise<void> {
  await importDb(new Uint8Array(await file.arrayBuffer()));
  setHandle(null);
  markClean();
}

/** 開いているファイルに上書き保存。ハンドルがなければ false */
export async function saveToCurrentHandle(): Promise<boolean> {
  if (!currentHandle) return false;
  if (!(await ensurePermission(currentHandle, 'readwrite'))) {
    setState({ perm: await queryPerm(currentHandle) });
    throw new Error('ファイルへの書き込みが許可されませんでした。「前回の保存先に再接続」を押してください');
  }
  const bytes = await exportDb();
  const ws = await currentHandle.createWritable();
  await ws.write(bytes as BufferSource);
  await ws.close();
  markClean();
  setState({ perm: 'granted' });
  stampSaved();
  return true;
}

export function defaultFileName() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${appSlug()}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.sqlite`;
}

/** 新しいファイルを作成（または名前を付けて）保存先にする。キャンセル時は false */
export async function saveAsWithPicker(): Promise<boolean> {
  try {
    const h = await w.showSaveFilePicker!({ suggestedName: currentHandle?.name ?? defaultFileName(), types: PICKER_TYPES });
    setHandle(h);
    return saveToCurrentHandle();
  } catch (e) {
    if (isAbort(e)) return false;
    throw e;
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** ダウンロードとして保存（全ブラウザ対応） */
export async function downloadDb(): Promise<void> {
  const bytes = await exportDb();
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.sqlite3' }), defaultFileName());
  markClean();
  stampSaved();
}

/** Web Share API でファイルを共有できる端末か */
export function canShareFiles(): boolean {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.sqlite', { type: 'application/octet-stream' })] });
  } catch {
    return false;
  }
}

/**
 * 共有シート（Google Drive / iCloud Drive 等へ直接保存可）で .sqlite を送る。
 * 非対応端末は通常のダウンロードにフォールバック。戻り値: 'shared' | 'downloaded' | false(キャンセル)
 */
export async function shareDb(): Promise<'shared' | 'downloaded' | false> {
  if (canShareFiles()) {
    const bytes = await exportDb();
    const file = new File([bytes as BlobPart], defaultFileName(), { type: 'application/octet-stream' });
    try {
      await navigator.share({ files: [file], title: `${getAppName()} データベース` });
      markClean();
      stampSaved();
      return 'shared';
    } catch (e) {
      if (isAbort(e)) return false;
      // 共有に失敗した場合はダウンロードへ
    }
  }
  await downloadDb();
  return 'downloaded';
}

export function forgetHandle() {
  setHandle(null);
}

// ---------------------------------------------------------------- 自動上書き保存

let autoTimer: ReturnType<typeof setTimeout> | undefined;
let autoBusy = false;

/** アプリ起動時に1回呼ぶ。データ変更時刻の記録と、連携ファイルへの自動上書き保存（設定ON時）を担う */
export function initAutoSave() {
  onDbChange(() => {
    const t = Date.now();
    localStorage.setItem(LS_CHANGE, String(t));
    setState({ lastChange: t });
    if (!getSettings().autoSaveToFile || !currentHandle) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(async () => {
      // 読み込み直後など、すでに保存済みなら何もしない
      if (autoBusy || !isDirty() || !currentHandle) return;
      // 権限ダイアログは出さず、許可済みのときだけ保存（再接続はユーザー操作で）
      if ((await queryPerm(currentHandle)) !== 'granted') {
        setState({ perm: 'prompt' });
        return;
      }
      autoBusy = true;
      try {
        await saveToCurrentHandle();
      } catch (e) {
        toast(`自動保存に失敗しました: ${(e as Error).message}`, 'error');
      } finally {
        autoBusy = false;
      }
    }, 1500);
  });
}
