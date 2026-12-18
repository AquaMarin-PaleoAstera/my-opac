/// <reference lib="es2022" />
/**
 * SQLite ワーカー。
 * - 第一候補: opfs-sahpool VFS（SharedArrayBuffer / COOP・COEP 不要。GitHub Pages で動作）
 * - フォールバック: メモリDB + IndexedDB スナップショット永続化
 * UIスレッドをブロックしないよう、すべてのDB処理はこのワーカー内で行う。
 */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { APPLICATION_ID, DB_SCHEMA_VERSION, ENSURE_CORE_SQL, MIGRATIONS, REINDEX_ALL_SQL } from './schema';
import type { WorkerRequest, WorkerResponse, Param, DbMode } from './protocol';
import { STORAGE_NS } from '../lib/ns';

type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
type DB = InstanceType<Sqlite3['oo1']['DB']>;
type PoolUtil = Awaited<ReturnType<Sqlite3['installOpfsSAHPoolVfs']>>;

// 内部ストレージ名（変更すると既存データが読めなくなる。lib/ns.ts 参照）
const DB_FILE = `/${STORAGE_NS}.sqlite`;
const IDB_NAME = STORAGE_NS;
const IDB_STORE = 'snapshots';

const ctx = self as unknown as {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
};

let sqlite3: Sqlite3;
let db: DB;
let pool: PoolUtil | null = null;
let mode: DbMode = 'memory-idb';
let persistTimer: ReturnType<typeof setTimeout> | null = null;

// ---------------------------------------------------------------- 初期化

async function init(): Promise<{ mode: DbMode; sqliteVersion: string; warning?: string }> {
  sqlite3 = await sqlite3InitModule();
  let warning: string | undefined;
  try {
    pool = await sqlite3.installOpfsSAHPoolVfs({ name: `${STORAGE_NS}-pool`, directory: `.${STORAGE_NS}`, initialCapacity: 6 });
    db = new pool.OpfsSAHPoolDb(DB_FILE);
    mode = 'opfs-sahpool';
  } catch (e) {
    pool = null;
    console.warn('[db] opfs-sahpool を利用できません。IndexedDB 永続化にフォールバックします', e);
    const opfsLikely = typeof (globalThis as { FileSystemSyncAccessHandle?: unknown }).FileSystemSyncAccessHandle !== 'undefined';
    if (opfsLikely) {
      warning =
        'OPFSストレージを確保できませんでした（別のタブでこのアプリを開いている可能性があります）。一時的にIndexedDB保存モードで動作しています。';
    }
    mode = 'memory-idb';
    db = new sqlite3.oo1.DB(':memory:');
    const snap = await idbGet();
    if (snap) deserializeInto(db, snap);
  }
  setupConnection();
  migrate();
  return { mode, sqliteVersion: sqlite3.version.libVersion, warning };
}

function setupConnection() {
  db.exec('PRAGMA foreign_keys = ON;');
  db.createFunction('opac_norm', (_ctxPtr: number, v: unknown) => {
    if (v === null || v === undefined) return null;
    return String(v).normalize('NFKC').toLowerCase();
  });
}

/**
 * PRAGMA user_version に基づき、未適用のマイグレーションを古い順に1件ずつ適用する。
 * 各ステップはトランザクション内で実行し、失敗したらそのステップを丸ごと取り消す。
 */
function migrate() {
  const current = Number(db.selectValue('PRAGMA user_version') ?? 0);
  if (current > DB_SCHEMA_VERSION) {
    throw new Error(
      `このデータは新しいバージョンのアプリ（データ形式 v${current}）で保存されています。` +
        `アプリを最新版に更新してから開いてください（このアプリは v${DB_SCHEMA_VERSION} まで対応）。`,
    );
  }
  const pending = MIGRATIONS.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
  for (const m of pending) {
    db.exec('BEGIN');
    try {
      // 列の追加は、すでに存在していてもエラーにならないよう確認してから行う（冪等）
      for (const c of m.addColumns ?? []) {
        const cols = db.selectObjects(`PRAGMA table_info(${c.table})`).map((r) => String(r.name));
        if (cols.length > 0 && !cols.includes(c.column)) db.exec(`ALTER TABLE ${c.table} ADD COLUMN ${c.ddl}`);
      }
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`データベースの更新（v${m.version}: ${m.description}）に失敗しました: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (pending.length) console.info(`[db] schema migrated v${current} → v${DB_SCHEMA_VERSION}`);
  // 検索対象の列が増えたマイグレーションの後は、検索インデックスを作り直す（既存データがそのまま検索できるように）
  if (pending.some((m) => m.reindex)) {
    try {
      runBatch(REINDEX_ALL_SQL.map((sql) => ({ sql, params: [] })));
    } catch (e) {
      console.warn('[db] 検索インデックスの再構築に失敗しました', e);
    }
  }
  // 他ツールで編集され FTS 等が欠けたファイルに備え、必須オブジェクトの存在を保証（冪等）
  db.exec(ENSURE_CORE_SQL);
}

/** 読み込むファイルが本アプリ用か、マイグレーション前に確認（無関係な SQLite に表を作ってしまわないように） */
function preflight() {
  const appId = Number(db.selectValue('PRAGMA application_id') ?? 0);
  if (appId !== 0 && appId !== APPLICATION_ID) throw new Error('別のアプリで作成された SQLite ファイルのため開けません。');
  const tables = db.selectValues("SELECT name FROM sqlite_master WHERE type = 'table'").map(String);
  if (tables.length > 0 && !tables.includes('items')) {
    throw new Error('このファイルは本アプリの蔵書データ形式ではありません（items テーブルがありません）。');
  }
}
function assertCompatible() {
  const cols = db.selectObjects('PRAGMA table_info(items)').map((r) => String(r.name));
  for (const c of ['id', 'title', 'material_type', 'created_at', 'updated_at']) {
    if (!cols.includes(c)) throw new Error(`このファイルは本アプリの蔵書データ形式ではありません（items.${c} がありません）`);
  }
}

// ---------------------------------------------------------------- 永続化（フォールバックモード）

function schedulePersist() {
  if (mode !== 'memory-idb') return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 600);
}

async function persistNow() {
  if (mode !== 'memory-idb') return;
  await idbPut(exportBytes());
}

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(): Promise<Uint8Array | null> {
  const idb = await idbOpen();
  return new Promise((resolve, reject) => {
    const req = idb.transaction(IDB_STORE).objectStore(IDB_STORE).get('main');
    req.onsuccess = () => resolve(req.result ? new Uint8Array(req.result as ArrayBuffer) : null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(bytes: Uint8Array): Promise<void> {
  const idb = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes.slice().buffer, 'main');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------- 入出力

function exportBytes(): Uint8Array {
  return sqlite3.capi.sqlite3_js_db_export(db.pointer!);
}

const SQLITE_HEADER = 'SQLite format 3\u0000';

function validateHeader(bytes: Uint8Array) {
  if (bytes.byteLength < 100) throw new Error('ファイルが小さすぎます。SQLiteファイルではありません。');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
  if (head !== SQLITE_HEADER) throw new Error('SQLite データベースファイルではありません。');
}

/** WALモードで保存されたファイルでも読めるよう、ヘッダを rollback journal モードに書き換える */
function toRollbackJournal(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  if (copy[18] === 2 || copy[19] === 2) {
    copy[18] = 1;
    copy[19] = 1;
  }
  return copy;
}

function deserializeInto(target: DB, bytes: Uint8Array) {
  const data = toRollbackJournal(bytes);
  const p = sqlite3.wasm.allocFromTypedArray(data);
  const { capi } = sqlite3;
  const rc = capi.sqlite3_deserialize(
    target.pointer!,
    'main',
    p,
    data.byteLength,
    data.byteLength,
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE,
  );
  target.checkRc(rc);
}

async function importBytes(bytes: Uint8Array) {
  validateHeader(bytes);
  const backup = exportBytes();
  const load = async (data: Uint8Array) => {
    db.close();
    if (pool) {
      await pool.importDb(DB_FILE, toRollbackJournal(data));
      db = new pool.OpfsSAHPoolDb(DB_FILE);
    } else {
      db = new sqlite3.oo1.DB(':memory:');
      deserializeInto(db, data);
    }
    setupConnection();
  };
  try {
    await load(bytes);
    preflight();
    migrate();
    assertCompatible();
    runBatch(REINDEX_ALL_SQL.map((sql) => ({ sql, params: [] })));
  } catch (e) {
    await load(backup);
    throw e;
  }
  await persistNow();
}

async function resetDb() {
  db.close();
  if (pool) {
    pool.unlink(DB_FILE);
    db = new pool.OpfsSAHPoolDb(DB_FILE);
  } else {
    db = new sqlite3.oo1.DB(':memory:');
  }
  setupConnection();
  migrate();
  await persistNow();
}

// ---------------------------------------------------------------- SQL実行

function bindOf(params?: Param[]) {
  return (params ?? []).map((p) => (p === undefined ? null : p));
}

function runBatch(stmts: { sql: string; params?: Param[] }[]) {
  db.exec('BEGIN');
  try {
    for (const s of stmts) db.exec({ sql: s.sql, bind: bindOf(s.params) as never });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

async function handle(req: WorkerRequest): Promise<{ result: unknown; transfer?: Transferable[] }> {
  switch (req.type) {
    case 'init':
      return { result: await init() };
    case 'query': {
      const rows = db.selectObjects(req.sql, bindOf(req.params) as never);
      return { result: rows };
    }
    case 'exec': {
      db.exec({ sql: req.sql, bind: bindOf(req.params) as never });
      schedulePersist();
      return { result: db.changes() };
    }
    case 'batch': {
      runBatch(req.statements);
      schedulePersist();
      return { result: true };
    }
    case 'export': {
      const bytes = exportBytes();
      return { result: bytes, transfer: [bytes.buffer] };
    }
    case 'import':
      await importBytes(req.bytes);
      return { result: true };
    case 'reset':
      await resetDb();
      return { result: true };
    case 'flush':
      await persistNow();
      return { result: true };
    case 'info': {
      const pageCount = Number(db.selectValue('PRAGMA page_count') ?? 0);
      const pageSize = Number(db.selectValue('PRAGMA page_size') ?? 0);
      return { result: { mode, sizeBytes: pageCount * pageSize, sqliteVersion: sqlite3.version.libVersion } };
    }
  }
}

// 要求は到着順に直列処理する（import 中に query が割り込まないように）
let chain: Promise<unknown> = Promise.resolve();

ctx.onmessage = (e) => {
  const req = e.data;
  chain = chain.then(async () => {
    let res: WorkerResponse;
    try {
      const { result, transfer } = await handle(req);
      res = { id: req.id, ok: true, result };
      ctx.postMessage(res, transfer);
    } catch (err) {
      res = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
      ctx.postMessage(res);
    }
  });
};
