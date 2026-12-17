/** メインスレッド側のDBクライアント（ワーカーへのRPC） */
import type { DbInfo, DbMode, Param, WorkerRequestBody, WorkerResponse } from './protocol';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const changeListeners = new Set<() => void>();
let initPromise: Promise<InitResult> | null = null;

export interface InitResult {
  mode: DbMode;
  sqliteVersion: string;
  warning?: string;
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      const p = pending.get(r.id);
      if (!p) return;
      pending.delete(r.id);
      if (r.ok) p.resolve(r.result);
      else p.reject(new Error(r.error));
    };
    worker.onerror = (e) => {
      console.error('[db worker]', e);
    };
  }
  return worker;
}

function call<T>(body: WorkerRequestBody, transfer?: Transferable[]): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...body, id }, transfer ?? []);
  });
}

export function initDb(): Promise<InitResult> {
  if (!initPromise) initPromise = call<InitResult>({ type: 'init' });
  return initPromise;
}

export async function query<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]> {
  await initDb();
  return call<T[]>({ type: 'query', sql, params });
}

export async function queryOne<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function exec(sql: string, params?: Param[]): Promise<number> {
  await initDb();
  const n = await call<number>({ type: 'exec', sql, params });
  notifyChange();
  return n;
}

export async function batch(statements: { sql: string; params?: Param[] }[]): Promise<void> {
  await initDb();
  await call({ type: 'batch', statements });
  notifyChange();
}

export async function exportDb(): Promise<Uint8Array> {
  await initDb();
  return call<Uint8Array>({ type: 'export' });
}

export async function importDb(bytes: Uint8Array): Promise<void> {
  await initDb();
  await call({ type: 'import', bytes }, [bytes.buffer]);
  notifyChange();
}

export async function resetDb(): Promise<void> {
  await initDb();
  await call({ type: 'reset' });
  notifyChange();
}

export async function flushDb(): Promise<void> {
  await initDb();
  await call({ type: 'flush' });
}

export async function dbInfo(): Promise<DbInfo> {
  await initDb();
  return call<DbInfo>({ type: 'info' });
}

/** データ変更の購読（一覧の再読込などに使用） */
export function onDbChange(cb: () => void): () => void {
  changeListeners.add(cb);
  return () => {
    changeListeners.delete(cb);
  };
}

let dirty = false;
const dirtyListeners = new Set<(d: boolean) => void>();

function notifyChange() {
  dirty = true;
  dirtyListeners.forEach((l) => l(true));
  changeListeners.forEach((l) => l());
}

/** 外部ファイルへの未保存変更があるか */
export function isDirty() {
  return dirty;
}
export function markClean() {
  dirty = false;
  dirtyListeners.forEach((l) => l(false));
}
export function onDirtyChange(cb: (d: boolean) => void): () => void {
  dirtyListeners.add(cb);
  return () => {
    dirtyListeners.delete(cb);
  };
}
