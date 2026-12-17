export type Param = string | number | null | undefined | Uint8Array;
export type DbMode = 'opfs-sahpool' | 'memory-idb';

export type WorkerRequestBody =
  | { type: 'init' }
  | { type: 'query'; sql: string; params?: Param[] }
  | { type: 'exec'; sql: string; params?: Param[] }
  | { type: 'batch'; statements: { sql: string; params?: Param[] }[] }
  | { type: 'export' }
  | { type: 'import'; bytes: Uint8Array }
  | { type: 'reset' }
  | { type: 'flush' }
  | { type: 'info' };

export type WorkerRequest = WorkerRequestBody & { id: number };

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export interface DbInfo {
  mode: DbMode;
  sizeBytes: number;
  sqliteVersion: string;
}
