/** 読書記録（reading_logs）のデータアクセス層。蔵書（items 等）とは完全に別テーブル */
import { batch, query, queryOne } from './client';
import type { Param } from './protocol';
import { REINDEX_READING_SQL } from './schema';
import { normalizeQuery } from './repo';
import type { ReadingLog, ReadingLogDraft, ReadingLogFilter, ReadingLogRow, ReadingStatus } from '../types';

type Stmt = { sql: string; params?: Param[] };

const LOG_COLUMNS = [
  'material_type', 'title', 'subtitle', 'title_kana', 'authors', 'publisher', 'published_date', 'series_title', 'volume', 'issue',
  'isbn', 'issn', 'ncid', 'ndl_id', 'other_id', 'cover_url',
  'reading_status', 'library_name', 'call_number', 'borrowed_date', 'due_date', 'returned_date',
  'rating', 'review', 'tags', 'source_item_id',
] as const;
type LogColumn = (typeof LOG_COLUMNS)[number];

function nowIso() {
  return new Date().toISOString();
}

function clean(v: unknown): Param {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return String(v);
}

export function parseTags(json: string | null | undefined): string[] {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function toLog(r: ReadingLogRow): ReadingLog {
  return { ...r, tags: parseTags(r.tags) };
}

// ---------------------------------------------------------------- 検索・一覧

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}

const SORTS: Record<NonNullable<ReadingLogFilter['sort']>, string> = {
  borrowed_desc: 'r.borrowed_date IS NULL, r.borrowed_date DESC, r.created_at DESC',
  borrowed_asc: 'r.borrowed_date IS NULL, r.borrowed_date ASC, r.created_at DESC',
  returned_desc: 'r.returned_date IS NULL, r.returned_date DESC, r.created_at DESC',
  created_desc: 'r.created_at DESC',
  rating_desc: 'r.rating IS NULL, r.rating DESC, r.created_at DESC',
};

function conditions(f: ReadingLogFilter): { where: string[]; params: Param[] } {
  const where: string[] = [];
  const params: Param[] = [];
  if (f.q?.trim()) {
    for (const term of normalizeQuery(f.q)) {
      if ([...term].length >= 3) {
        where.push(`r.id IN (SELECT log_id FROM reading_log_search WHERE reading_log_search MATCH ?)`);
        params.push(`body:"${term.replace(/"/g, '""')}"`);
      } else {
        where.push(`r.id IN (SELECT log_id FROM reading_log_search WHERE body LIKE ? ESCAPE '\\')`);
        params.push(`%${escapeLike(term)}%`);
      }
    }
  }
  if (f.status) {
    where.push('r.reading_status = ?');
    params.push(f.status);
  }
  if (f.library) {
    where.push('r.library_name = ?');
    params.push(f.library);
  }
  return { where, params };
}

export async function listReadingLogs(f: ReadingLogFilter = {}): Promise<ReadingLog[]> {
  const { where, params } = conditions(f);
  const rows = await query<ReadingLogRow>(
    `SELECT r.* FROM reading_logs r ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY ${SORTS[f.sort ?? 'borrowed_desc']} LIMIT ?`,
    [...params, f.limit ?? 500],
  );
  return rows.map(toLog);
}

export async function countFilteredLogs(f: ReadingLogFilter): Promise<number> {
  const { where, params } = conditions(f);
  const r = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM reading_logs r ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, params);
  return r?.n ?? 0;
}

export async function countReadingLogs(): Promise<number> {
  const r = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM reading_logs');
  return r?.n ?? 0;
}

export interface ReadingSummary {
  total: number;
  borrowing: number;
  finishedThisYear: number;
}

export async function getReadingSummary(): Promise<ReadingSummary> {
  const year = String(new Date().getFullYear());
  const r = await queryOne<{ total: number; borrowing: number; fin: number }>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(reading_status = 'borrowing'), 0) AS borrowing,
            COALESCE(SUM(reading_status = 'finished' AND substr(COALESCE(returned_date, borrowed_date), 1, 4) = ?), 0) AS fin
     FROM reading_logs`,
    [year],
  );
  return { total: r?.total ?? 0, borrowing: r?.borrowing ?? 0, finishedThisYear: r?.fin ?? 0 };
}

export interface ReadingFacets {
  libraries: string[];
  tags: string[];
}

/** 収蔵館・タグの候補（過去に入力したもの） */
export async function getReadingFacets(): Promise<ReadingFacets> {
  const libs = await query<{ v: string }>(
    `SELECT library_name AS v FROM reading_logs WHERE library_name IS NOT NULL AND library_name <> ''
     GROUP BY library_name ORDER BY MAX(updated_at) DESC`,
  );
  const tagRows = await query<{ tags: string }>(`SELECT tags FROM reading_logs WHERE tags IS NOT NULL AND tags <> '[]'`);
  const tagSet = new Set<string>();
  for (const t of tagRows) parseTags(t.tags).forEach((x) => tagSet.add(x));
  return { libraries: libs.map((l) => l.v), tags: [...tagSet].sort() };
}

// ---------------------------------------------------------------- 取得

export async function getReadingLog(id: string): Promise<ReadingLog | null> {
  const row = await queryOne<ReadingLogRow>('SELECT * FROM reading_logs WHERE id = ?', [id]);
  return row ? toLog(row) : null;
}

export async function getReadingLogCover(id: string): Promise<{ mime_type: string; image_blob: Uint8Array } | null> {
  return queryOne('SELECT mime_type, image_blob FROM reading_log_covers WHERE log_id = ?', [id]);
}

// ---------------------------------------------------------------- 保存・更新・削除

export async function saveReadingLog(draft: ReadingLogDraft): Promise<string> {
  const { id, stmts } = await buildReadingLogSave(draft);
  await batch(stmts);
  return id;
}

/** 1件分の保存SQLを組み立てる（実行はしない）。forceInsert：draft.id があっても新規 INSERT する */
export async function buildReadingLogSave(draft: ReadingLogDraft, opts: { forceInsert?: boolean } = {}): Promise<{ id: string; stmts: Stmt[] }> {
  const isNew = !draft.id || !!opts.forceInsert;
  const id = draft.id ?? crypto.randomUUID();
  const now = nowIso();
  const stmts: Stmt[] = [];

  const values = {} as Record<LogColumn, Param>;
  for (const c of LOG_COLUMNS) values[c] = clean((draft as unknown as Record<string, unknown>)[c]);
  values.title = values.title ?? '（無題）';
  values.material_type = values.material_type ?? 'book';
  values.reading_status = values.reading_status ?? 'finished';
  values.tags = JSON.stringify([...new Set(draft.tags.map((t) => t.trim()).filter(Boolean))]);
  const rating = Number(draft.rating);
  values.rating = Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;

  if (isNew) {
    const cols = ['id', ...LOG_COLUMNS, 'has_local_cover', 'created_at', 'updated_at'];
    stmts.push({
      sql: `INSERT INTO reading_logs (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      params: [id, ...LOG_COLUMNS.map((c) => values[c]), 0, now, now],
    });
  } else {
    stmts.push({
      sql: `UPDATE reading_logs SET ${LOG_COLUMNS.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      params: [...LOG_COLUMNS.map((c) => values[c]), now, id],
    });
  }

  if (draft.coverBlob instanceof Blob) {
    const bytes = new Uint8Array(await draft.coverBlob.arrayBuffer());
    stmts.push({
      sql: 'INSERT OR REPLACE INTO reading_log_covers (log_id, mime_type, image_blob) VALUES (?, ?, ?)',
      params: [id, draft.coverBlob.type || 'image/webp', bytes],
    });
  } else if (draft.coverBlob === null) {
    stmts.push({ sql: 'DELETE FROM reading_log_covers WHERE log_id = ?', params: [id] });
  }
  stmts.push({
    sql: 'UPDATE reading_logs SET has_local_cover = EXISTS (SELECT 1 FROM reading_log_covers WHERE log_id = ?) WHERE id = ?',
    params: [id, id],
  });
  stmts.push(...REINDEX_READING_SQL.map((sql) => ({ sql, params: [id] })));
  return { id, stmts };
}

/** 感想だけを更新するクイック保存（書誌・期間などには触れない） */
export async function updateReadingReview(id: string, review: string | null): Promise<void> {
  await batch([
    { sql: 'UPDATE reading_logs SET review = ?, updated_at = ? WHERE id = ?', params: [clean(review), nowIso(), id] },
    ...REINDEX_READING_SQL.map((sql) => ({ sql, params: [id] })),
  ]);
}

/** 評価（1〜5、null で解除）だけを更新するクイック保存 */
export async function updateReadingRating(id: string, rating: number | null): Promise<void> {
  const v = rating !== null && Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;
  await batch([{ sql: 'UPDATE reading_logs SET rating = ?, updated_at = ? WHERE id = ?', params: [v, nowIso(), id] }]);
}

/** 返却・読了にする（ステータスと返却日だけを更新） */
export async function markReadingReturned(id: string, date: string): Promise<void> {
  await batch([
    {
      sql: `UPDATE reading_logs SET reading_status = 'finished', returned_date = ?, updated_at = ? WHERE id = ?`,
      params: [date, nowIso(), id],
    },
  ]);
}

export async function setReadingStatus(id: string, status: ReadingStatus): Promise<void> {
  await batch([{ sql: 'UPDATE reading_logs SET reading_status = ?, updated_at = ? WHERE id = ?', params: [status, nowIso(), id] }]);
}

export async function deleteReadingLog(id: string): Promise<void> {
  await batch([
    { sql: 'DELETE FROM reading_log_covers WHERE log_id = ?', params: [id] },
    { sql: 'DELETE FROM reading_logs WHERE id = ?', params: [id] },
    { sql: 'DELETE FROM reading_log_search WHERE log_id = ?', params: [id] },
  ]);
}

export async function findReadingLogByIsbn(isbn: string): Promise<{ id: string; title: string }[]> {
  return query('SELECT id, title FROM reading_logs WHERE isbn = ? ORDER BY created_at DESC', [isbn]);
}

/** 書き出し用：件数制限なしで全件（登録順） */
export async function exportAllReadingLogs(): Promise<ReadingLog[]> {
  const rows = await query<ReadingLogRow>('SELECT * FROM reading_logs ORDER BY created_at');
  return rows.map(toLog);
}
