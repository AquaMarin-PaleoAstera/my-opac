/**
 * Googleドライブ同期（任意機能）
 *
 * - 利用者が「Googleログインで連携」を押したときだけ有効になる。
 * - 権限は drive.file（このアプリが作成したファイルだけを読み書きできる）。
 *   利用者のドライブ内の他のファイルは見えない。
 * - データベースファイル（.sqlite形式）を1つ、利用者自身のドライブに置き、
 *   編集のたびに上書き保存・起動時や画面復帰時に新しい版を取り込む。
 * - 開発者のサーバーは経由しない（ブラウザ ⇔ Google のみ）。
 *
 * 認証は Google Identity Services のトークン方式（ポップアップ）。ポップアップが開けない環境
 * （一部のホーム画面アプリ等）ではリダイレクト方式に切り替える。アクセストークンの有効期限は約1時間で、
 * 切れたら利用者の操作（ボタン）で取り直す。
 */
import { useSyncExternalStore } from 'react';
import { exportDb, importDb, onDbChange } from '../db/client';
import { countItems } from '../db/repo';
import { countReadingLogs } from '../db/readingRepo';
import { lastChangeTime } from './fileAccess';
import { getSettings, updateSettings } from './settings';
import { STORAGE_NS, lsKey } from './ns';
import { appSlug } from './appName';
import { toast } from './hooks';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,name,version,modifiedTime,size,trashed';
const MIME = 'application/vnd.sqlite3';

const LS_STATE = lsKey('gdrive');
const LS_TOKEN = lsKey('gdriveToken');
const SS_REDIRECT = lsKey('gdriveRedirect');

export function googleClientId(): string {
  return getSettings().googleClientId.trim() || import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
}

// ---------------------------------------------------------------- 状態

/** 端末に保存する連携情報 */
interface Persisted {
  enabled: boolean;
  fileId: string | null;
  fileName: string | null;
  /** 最後に同期したときのドライブ側ファイルの版番号 */
  remoteVersion: string | null;
  /** 最後に同期した時刻（この端末の時計） */
  syncedAt: number | null;
}

export type DriveStatus =
  | 'off' // 未連携
  | 'idle' // 同期済み
  | 'pending' // この端末に未同期の変更あり
  | 'syncing'
  | 'needAuth' // ログインの有効期限切れ（ボタンで再ログイン）
  | 'conflict' // 両方で変更あり → 利用者が選ぶ
  | 'choose' // 初回連携：この端末とドライブの両方にデータがある → 利用者が選ぶ
  | 'error';

export interface DriveState extends Persisted {
  status: DriveStatus;
  error: string | null;
  /** conflict / choose のとき、ドライブ側の最終更新時刻 */
  remoteModified: string | null;
}

function loadPersisted(): Persisted {
  try {
    const raw = localStorage.getItem(LS_STATE);
    if (raw) return { enabled: false, fileId: null, fileName: null, remoteVersion: null, syncedAt: null, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { enabled: false, fileId: null, fileName: null, remoteVersion: null, syncedAt: null };
}

let state: DriveState = (() => {
  const p = loadPersisted();
  return { ...p, status: p.enabled ? 'idle' : 'off', error: null, remoteModified: null };
})();
const listeners = new Set<() => void>();

function setState(patch: Partial<DriveState>) {
  state = { ...state, ...patch };
  const { enabled, fileId, fileName, remoteVersion, syncedAt } = state;
  localStorage.setItem(LS_STATE, JSON.stringify({ enabled, fileId, fileName, remoteVersion, syncedAt }));
  listeners.forEach((l) => l());
}

export function getDriveState(): DriveState {
  return state;
}

export function useDriveState(): DriveState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

/** この端末に、ドライブへまだ送っていない変更があるか */
function localChanged(): boolean {
  return lastChangeTime() > (state.syncedAt ?? 0);
}

// ---------------------------------------------------------------- アクセストークン

interface Token {
  access_token: string;
  expires_at: number;
}

function readToken(): Token | null {
  try {
    const t = JSON.parse(localStorage.getItem(LS_TOKEN) ?? 'null') as Token | null;
    return t && t.expires_at - 60_000 > Date.now() ? t : null;
  } catch {
    return null;
  }
}

function saveToken(access_token: string, expiresInSec: number) {
  localStorage.setItem(LS_TOKEN, JSON.stringify({ access_token, expires_at: Date.now() + expiresInSec * 1000 }));
}

function clearToken() {
  localStorage.removeItem(LS_TOKEN);
}

export function hasValidToken(): boolean {
  return !!readToken();
}

// Google Identity Services の最小限の型
interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}
interface GoogleOAuth2 {
  initTokenClient(cfg: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string; message?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}
type GoogleWindow = Window & { google?: { accounts?: { oauth2?: GoogleOAuth2 } } };

let gisPromise: Promise<GoogleOAuth2> | null = null;

/**
 * Google のログイン用スクリプトを先読みする。
 * ポップアップはクリック直後でないとブロックされるため、ボタンを押す前に読み込んでおく。
 */
export function preloadGoogle(): Promise<GoogleOAuth2> {
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<GoogleOAuth2>((resolve, reject) => {
    const g = (window as GoogleWindow).google?.accounts?.oauth2;
    if (g) return resolve(g);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      const o = (window as GoogleWindow).google?.accounts?.oauth2;
      if (o) resolve(o);
      else reject(new Error('Googleのログイン機能を読み込めませんでした'));
    };
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('Googleのログイン機能を読み込めませんでした（オフライン、またはブロックされています）'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

function gisLoaded(): GoogleOAuth2 | null {
  return (window as GoogleWindow).google?.accounts?.oauth2 ?? null;
}

/**
 * ポップアップでログインしてトークンを得る。必ずボタンのクリック処理の中から（await を挟まずに）呼ぶこと。
 * ポップアップが開けない環境ではリダイレクト方式へ切り替える（この場合ページ遷移するので戻らない）。
 */
function requestTokenInteractive(): Promise<void> {
  const clientId = googleClientId();
  if (!clientId) return Promise.reject(new Error('Googleドライブ連携の準備（クライアントIDの設定）がされていません'));
  const oauth = gisLoaded();
  if (!oauth) {
    // スクリプト未読込：クリック中に読み込んでいるとポップアップがブロックされるため、リダイレクト方式で
    startRedirectLogin(clientId);
    return new Promise(() => {});
  }
  return new Promise<void>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new Error(r.error === 'access_denied' ? 'Googleドライブへのアクセスが許可されませんでした' : `ログインに失敗しました（${r.error_description || r.error}）`));
          return;
        }
        saveToken(r.access_token, Number(r.expires_in) || 3600);
        resolve();
      },
      error_callback: (e) => {
        if (e.type === 'popup_failed_to_open') {
          startRedirectLogin(clientId);
          return;
        }
        reject(new Error(e.type === 'popup_closed' ? 'ログイン画面が閉じられました' : `ログインに失敗しました（${e.message || e.type}）`));
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

/** リダイレクト方式のログイン（ポップアップが使えない環境向け） */
function startRedirectLogin(clientId: string) {
  const redirect = location.origin + location.pathname;
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(SS_REDIRECT, JSON.stringify({ nonce, back: location.hash || '#/' }));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state: nonce,
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

/**
 * リダイレクト方式のログインから戻ってきたとき、URL の #access_token=... を受け取る。
 * ルーター（#/パス）が読む前、アプリ起動の最初に呼ぶ。
 */
export function consumeRedirectToken() {
  const h = location.hash;
  if (!h.includes('access_token=') && !h.includes('error=')) return;
  const p = new URLSearchParams(h.slice(1));
  let saved: { nonce: string; back: string } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(SS_REDIRECT) ?? 'null');
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(SS_REDIRECT);
  const token = p.get('access_token');
  if (token && saved && p.get('state') === saved.nonce) {
    saveToken(token, Number(p.get('expires_in')) || 3600);
    if (!state.enabled) setState({ enabled: true, status: 'idle' });
    pendingAfterRedirect = true;
  }
  history.replaceState(null, '', location.pathname + location.search + (saved?.back ?? '#/'));
}
let pendingAfterRedirect = false;

// ---------------------------------------------------------------- Drive API

class DriveHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  const t = readToken();
  if (!t) throw new DriveHttpError(401, 'ログインの有効期限が切れました');
  const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t.access_token}` } });
  if (res.status === 401) {
    clearToken();
    throw new DriveHttpError(401, 'ログインの有効期限が切れました');
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? msg;
    } catch {
      /* ignore */
    }
    throw new DriveHttpError(res.status, `Googleドライブでエラーが発生しました（${msg}）`);
  }
  return res;
}

interface DriveFile {
  id: string;
  name: string;
  version: string;
  modifiedTime: string;
  size?: string;
  trashed?: boolean;
}

async function findAppFile(): Promise<DriveFile | null> {
  const q = `appProperties has { key='opacApp' and value='${STORAGE_NS}' } and trashed = false`;
  const params = new URLSearchParams({ q, fields: `files(${FIELDS})`, orderBy: 'modifiedTime desc', pageSize: '10', spaces: 'drive' });
  const data = (await (await api(`${API}?${params}`)).json()) as { files?: DriveFile[] };
  return data.files?.[0] ?? null;
}

async function getMeta(id: string): Promise<DriveFile | null> {
  try {
    const f = (await (await api(`${API}/${id}?fields=${FIELDS}`)).json()) as DriveFile;
    return f.trashed ? null : f;
  } catch (e) {
    if (e instanceof DriveHttpError && e.status === 404) return null;
    throw e;
  }
}

async function download(id: string): Promise<Uint8Array> {
  return new Uint8Array(await (await api(`${API}/${id}?alt=media`)).arrayBuffer());
}

async function createFile(bytes: Uint8Array): Promise<DriveFile> {
  const meta = {
    name: `${appSlug()}-library.sqlite`,
    mimeType: MIME,
    description: '蔵書管理アプリのデータベースファイル（.sqlite形式）。アプリの「Googleドライブと同期」で自動更新されます。',
    appProperties: { opacApp: STORAGE_NS },
  };
  const boundary = `opac${crypto.randomUUID()}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${MIME}\r\n\r\n`,
    bytes as BlobPart,
    `\r\n--${boundary}--`,
  ]);
  const res = await api(`${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()) as DriveFile;
}

async function updateFile(id: string, bytes: Uint8Array): Promise<DriveFile> {
  const res = await api(`${UPLOAD}/${id}?uploadType=media&fields=${FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': MIME },
    body: bytes as BodyInit,
  });
  return (await res.json()) as DriveFile;
}

// ---------------------------------------------------------------- 同期

function linked(f: DriveFile, syncedAt = Date.now()) {
  setState({ fileId: f.id, fileName: f.name, remoteVersion: f.version, syncedAt, status: 'idle', error: null, remoteModified: null });
}

async function pushLocal(fileId: string | null): Promise<void> {
  const bytes = await exportDb();
  const startedAt = Date.now();
  const f = fileId ? await updateFile(fileId, bytes) : await createFile(bytes);
  // 送信中に編集されていたら、その分は次回送る
  linked(f, Math.min(startedAt, Date.now()));
}

async function pullRemote(f: DriveFile): Promise<void> {
  const bytes = await download(f.id);
  await importDb(bytes);
  linked(f);
}

let busy = false;
let again = false;

/**
 * 同期を1回行う。
 * - interactive=false（自動）：ログインが切れていたら needAuth にして終わる
 * - 変更がどちらか一方だけなら自動で送る／取り込む。両方で変更があれば conflict にして利用者に選んでもらう
 */
export async function syncNow(opts: { interactive?: boolean } = {}): Promise<void> {
  if (!state.enabled) return;
  if (busy) {
    again = true;
    return;
  }
  if (!readToken()) {
    if (!opts.interactive) {
      setState({ status: 'needAuth' });
      return;
    }
    await requestTokenInteractive();
  }
  busy = true;
  setState({ status: 'syncing', error: null });
  try {
    if (!state.fileId) {
      await firstLink();
      return;
    }
    const meta = await getMeta(state.fileId);
    if (!meta) {
      // ドライブ側で削除された：この端末のデータで作り直す
      setState({ fileId: null, fileName: null, remoteVersion: null });
      await pushLocal(null);
      toast('Googleドライブにファイルが見つからなかったため、この端末のデータで作り直しました', 'info');
      return;
    }
    const remoteChanged = meta.version !== state.remoteVersion;
    const local = localChanged();
    if (remoteChanged && local) {
      setState({ status: 'conflict', remoteModified: meta.modifiedTime });
      toast('この端末とGoogleドライブの両方で変更がありました。保存設定でどちらを残すか選んでください', 'error');
    } else if (remoteChanged) {
      await pullRemote(meta);
      toast('Googleドライブから最新のデータを読み込みました', 'success');
    } else if (local) {
      await pushLocal(meta.id);
    } else {
      setState({ status: 'idle' });
    }
  } catch (e) {
    handleError(e);
  } finally {
    busy = false;
    if (again) {
      again = false;
      if (state.status === 'idle' || state.status === 'pending') void syncNow();
    }
  }
}

/** この端末で初めて連携するとき：ドライブ側に既存ファイルがあるかで分岐 */
async function firstLink() {
  const remote = await findAppFile();
  if (!remote) {
    await pushLocal(null);
    toast('Googleドライブにデータベースファイルを作成しました', 'success');
    return;
  }
  // 蔵書・読書記録のどちらかがあれば「端末にもデータあり」として、上書きせずに選んでもらう
  const localCount = (await countItems()) + (await countReadingLogs());
  if (localCount === 0) {
    await pullRemote(remote);
    toast('Googleドライブのデータを読み込みました', 'success');
    return;
  }
  // 両方にデータがある：利用者に選んでもらう
  setState({ fileId: remote.id, fileName: remote.name, remoteVersion: null, status: 'choose', remoteModified: remote.modifiedTime });
}

function handleError(e: unknown) {
  if (e instanceof DriveHttpError && e.status === 401) {
    setState({ status: 'needAuth', error: null });
    return;
  }
  const msg = (e as Error).message || String(e);
  const offline = !navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(msg);
  setState({ status: 'error', error: offline ? 'インターネットに接続できません。つながったら自動で同期します' : msg });
}

/** conflict / choose の解決。'drive' = ドライブの内容を使う、'device' = この端末の内容でドライブを上書き */
export async function resolveWith(choice: 'drive' | 'device'): Promise<void> {
  if (!state.fileId) return;
  if (!readToken()) await requestTokenInteractive();
  busy = true;
  setState({ status: 'syncing', error: null });
  try {
    const meta = await getMeta(state.fileId);
    if (choice === 'drive') {
      if (!meta) throw new Error('Googleドライブのファイルが見つかりません');
      await pullRemote(meta);
      toast('Googleドライブのデータに切り替えました', 'success');
    } else {
      await pushLocal(meta ? meta.id : null);
      toast('この端末のデータでGoogleドライブを上書きしました', 'success');
    }
  } catch (e) {
    handleError(e);
  } finally {
    busy = false;
  }
}

/** 「Googleログインで連携」ボタン。クリック処理の中から直接呼ぶこと */
export async function connectDrive(): Promise<void> {
  await requestTokenInteractive();
  setState({ enabled: true, status: 'idle', error: null });
  await syncNow({ interactive: true });
}

/** 期限切れ後の再ログイン（クリック処理の中から直接呼ぶ） */
export async function reloginDrive(): Promise<void> {
  await requestTokenInteractive();
  await syncNow({ interactive: true });
}

/** 連携を解除（ドライブ上のファイルは残す） */
export function disconnectDrive() {
  const t = readToken();
  if (t) gisLoaded()?.revoke(t.access_token);
  clearToken();
  setState({ enabled: false, fileId: null, fileName: null, remoteVersion: null, syncedAt: null, status: 'off', error: null, remoteModified: null });
}

// ---------------------------------------------------------------- 自動同期

let timer: ReturnType<typeof setTimeout> | undefined;

/** アプリ起動時に1回呼ぶ（DB初期化後） */
export function initDriveSync() {
  if (state.enabled) void preloadGoogle().catch(() => {});

  // 編集のたびに（少し待ってから）送る
  onDbChange(() => {
    if (!state.enabled || state.status === 'conflict' || state.status === 'choose') return;
    if (state.status === 'idle') setState({ status: 'pending' });
    if (!getSettings().driveAutoSync) return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 3000);
  });

  // 画面に戻ってきたとき・オンラインに戻ったときに、他の端末での変更を取り込む
  const wake = () => {
    if (document.visibilityState === 'visible' && state.enabled && getSettings().driveAutoSync) void syncNow();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  if (state.enabled) {
    if (pendingAfterRedirect) {
      pendingAfterRedirect = false;
      void syncNow();
    } else if (getSettings().driveAutoSync) void syncNow();
  }
}

/** 設定画面用：自動同期の切り替え */
export function setDriveAutoSync(on: boolean) {
  updateSettings({ driveAutoSync: on });
  if (on) void syncNow();
}
