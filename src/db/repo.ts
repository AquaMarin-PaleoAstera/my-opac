/** データアクセス層（SQL はすべてここに集約） */
import { batch, query, queryOne, exec } from './client';
import type { Param } from './protocol';
import { REINDEX_ITEM_SQL } from './schema';
import type { Identifier, ItemAuthor, ItemDraft, ItemFilter, ItemFull, ItemRow, ItemSummary } from '../types';

export type Stmt = { sql: string; params?: Param[] };

const ITEM_COLUMNS = [
  'material_type', 'title', 'subtitle', 'title_kana', 'publisher', 'published_date', 'edition', 'extent', 'language',
  'series_title', 'volume', 'issue', 'event_info',
  'acquisition_type', 'acquired_date', 'acquired_from', 'price', 'currency', 'list_price',
  'status', 'location', 'lent_to', 'ndc', 'notes', 'cover_url', 'custom_json',
] as const;

type ItemColumn = (typeof ITEM_COLUMNS)[number];

const AUTHORS_TEXT_SQL = `(SELECT group_concat(a.name, ', ' ORDER BY ia.sort_order)
  FROM item_authors ia JOIN authors a ON a.id = ia.author_id WHERE ia.item_id = i.id) AS authors_text`;

// ---------------------------------------------------------------- 検索

export function normalizeQuery(q: string): string[] {
  return q
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (/^[\dx-]{10,17}$/.test(t) ? t.replace(/-/g, '') : t));
}

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}

function searchConditions(q: string): { where: string[]; params: Param[] } {
  const where: string[] = [];
  const params: Param[] = [];
  for (const term of normalizeQuery(q)) {
    if ([...term].length >= 3) {
      // trigram FTS のインデックス検索
      where.push(`i.id IN (SELECT item_id FROM search_index WHERE search_index MATCH ?)`);
      params.push(`body:"${term.replace(/"/g, '""')}"`);
    } else {
      // 1〜2文字は trigram が効かないため同じ本文を LIKE で走査（取りこぼし防止）
      where.push(`i.id IN (SELECT item_id FROM search_index WHERE body LIKE ? ESCAPE '\\')`);
      params.push(`%${escapeLike(term)}%`);
    }
  }
  return { where, params };
}

const SORTS: Record<NonNullable<ItemFilter['sort']>, string> = {
  updated: 'i.updated_at DESC',
  title: `COALESCE(NULLIF(i.title_kana, ''), i.title) COLLATE NOCASE, i.title`,
  published: `i.published_date IS NULL, i.published_date DESC, i.title`,
  acquired: `i.acquired_date IS NULL, i.acquired_date DESC, i.updated_at DESC`,
};

function filterConditions(f: ItemFilter): { where: string[]; params: Param[] } {
  const where: string[] = [];
  const params: Param[] = [];
  if (f.q?.trim()) {
    const s = searchConditions(f.q);
    where.push(...s.where);
    params.push(...s.params);
  }
  if (f.material_type) {
    where.push('i.material_type = ?');
    params.push(f.material_type);
  }
  if (f.status) {
    where.push('i.status = ?');
    params.push(f.status);
  }
  if (f.location) {
    where.push('i.location = ?');
    params.push(f.location);
  }
  if (f.tag) {
    where.push('i.id IN (SELECT it.item_id FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE t.name = ?)');
    params.push(f.tag);
  }
  return { where, params };
}

export async function listItems(f: ItemFilter = {}): Promise<ItemSummary[]> {
  const { where, params } = filterConditions(f);
  const sql = `SELECT i.*, ${AUTHORS_TEXT_SQL} FROM items i
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${SORTS[f.sort ?? 'updated']}
    LIMIT ?`;
  params.push(f.limit ?? 300);
  return query<ItemSummary>(sql, params);
}
/** 絞り込み条件に合う総件数（件数制限なし） */
export async function countFiltered(f: ItemFilter): Promise<number> {
  const { where, params } = filterConditions(f);
  const r = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM items i ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, params);
  return r?.n ?? 0;
}

export async function countItems(): Promise<number> {
  const r = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM items');
  return r?.n ?? 0;
}

// ---------------------------------------------------------------- 取得

export async function getItem(id: string): Promise<ItemFull | null> {
  const row = await queryOne<ItemRow>('SELECT * FROM items WHERE id = ?', [id]);
  if (!row) return null;
  const [identifiers, authors, tags] = await Promise.all([
    query<Identifier>('SELECT id_type, id_value FROM identifiers WHERE item_id = ? ORDER BY id', [id]),
    query<ItemAuthor>(
      `SELECT a.name, a.name_kana, ia.role FROM item_authors ia JOIN authors a ON a.id = ia.author_id
       WHERE ia.item_id = ? ORDER BY ia.sort_order`,
      [id],
    ),
    query<{ name: string }>(
      'SELECT t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = ? ORDER BY t.name',
      [id],
    ),
  ]);
  return { ...row, identifiers, authors, tags: tags.map((t) => t.name) };
}

export async function getCover(id: string): Promise<{ mime_type: string; image_blob: Uint8Array } | null> {
  return queryOne('SELECT mime_type, image_blob FROM covers WHERE item_id = ?', [id]);
}

// ---------------------------------------------------------------- 保存・削除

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

export async function saveItem(draft: ItemDraft): Promise<string> {
  const { id, stmts } = await buildItemSave(draft);
  await batch(stmts);
  return id;
}

export interface BuildItemOptions {
  /** true：draft.id があっても新規 INSERT する（取り込みで元のIDを引き継ぐとき） */
  forceInsert?: boolean;
  /** 更新時にも感想・内容メモ（review）を書き込む（取り込みの上書き更新用） */
  writeReview?: boolean;
  /** 孤立した著者・タグの掃除を入れるか（一括取り込みでは最後に1回だけ行う） */
  cleanup?: boolean;
}

/** 1件分の保存SQLを組み立てる（実行はしない）。一括取り込みで1トランザクションにまとめるために分離 */
export async function buildItemSave(draft: ItemDraft, opts: BuildItemOptions = {}): Promise<{ id: string; stmts: Stmt[] }> {
  const isNew = !draft.id || !!opts.forceInsert;
  const id = draft.id ?? crypto.randomUUID();
  const now = nowIso();
  const stmts: Stmt[] = [];

  const values: Record<ItemColumn, Param> = {} as Record<ItemColumn, Param>;
  for (const c of ITEM_COLUMNS) values[c] = clean(draft[c]);
  values.title = values.title ?? '（無題）';
  values.material_type = values.material_type ?? 'book';
  values.status = values.status ?? 'owned';
  values.custom_json = values.custom_json ?? '{}';

  if (isNew) {
    // 感想・内容メモ（review）は新規登録のときだけここで保存する。
    // 既存資料の編集フォームでは触らない（クイック編集で書いた感想を古い値で上書きしないため）。
    const cols = ['id', ...ITEM_COLUMNS, 'review', 'has_local_cover', 'created_at', 'updated_at'];
    stmts.push({
      sql: `INSERT INTO items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      params: [id, ...ITEM_COLUMNS.map((c) => values[c]), clean(draft.review), 0, now, now],
    });
  } else if (opts.writeReview) {
    stmts.push({
      sql: `UPDATE items SET ${ITEM_COLUMNS.map((c) => `${c} = ?`).join(', ')}, review = ?, updated_at = ? WHERE id = ?`,
      params: [...ITEM_COLUMNS.map((c) => values[c]), clean(draft.review), now, id],
    });
  } else {
    stmts.push({
      sql: `UPDATE items SET ${ITEM_COLUMNS.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      params: [...ITEM_COLUMNS.map((c) => values[c]), now, id],
    });
  }

  // 識別子
  stmts.push({ sql: 'DELETE FROM identifiers WHERE item_id = ?', params: [id] });
  for (const ident of draft.identifiers) {
    const v = clean(ident.id_value);
    if (!v) continue;
    stmts.push({
      sql: 'INSERT OR IGNORE INTO identifiers (item_id, id_type, id_value) VALUES (?, ?, ?)',
      params: [id, ident.id_type, v],
    });
  }

  // 著者
  stmts.push({ sql: 'DELETE FROM item_authors WHERE item_id = ?', params: [id] });
  draft.authors.forEach((a, i) => {
    const name = clean(a.name);
    if (!name) return;
    stmts.push({
      sql: `INSERT INTO authors (name, name_kana) VALUES (?, ?)
            ON CONFLICT(name) DO UPDATE SET name_kana = COALESCE(excluded.name_kana, authors.name_kana)`,
      params: [name, clean(a.name_kana)],
    });
    stmts.push({
      sql: `INSERT OR IGNORE INTO item_authors (item_id, author_id, role, sort_order)
            SELECT ?, id, ?, ? FROM authors WHERE name = ?`,
      params: [id, clean(a.role) ?? '著', i, name],
    });
  });

  // タグ
  stmts.push({ sql: 'DELETE FROM item_tags WHERE item_id = ?', params: [id] });
  for (const t of draft.tags) {
    const name = clean(t);
    if (!name) continue;
    stmts.push({ sql: 'INSERT OR IGNORE INTO tags (name) VALUES (?)', params: [name] });
    stmts.push({
      sql: 'INSERT OR IGNORE INTO item_tags (item_id, tag_id) SELECT ?, id FROM tags WHERE name = ?',
      params: [id, name],
    });
  }

  // 表紙
  if (draft.coverBlob instanceof Blob) {
    const bytes = new Uint8Array(await draft.coverBlob.arrayBuffer());
    stmts.push({
      sql: 'INSERT OR REPLACE INTO covers (item_id, mime_type, image_blob) VALUES (?, ?, ?)',
      params: [id, draft.coverBlob.type || 'image/webp', bytes],
    });
  } else if (draft.coverBlob === null) {
    stmts.push({ sql: 'DELETE FROM covers WHERE item_id = ?', params: [id] });
  }
  stmts.push({
    sql: 'UPDATE items SET has_local_cover = EXISTS (SELECT 1 FROM covers WHERE item_id = ?) WHERE id = ?',
    params: [id, id],
  });

  if (opts.cleanup !== false) stmts.push(...orphanCleanup());
  stmts.push(...REINDEX_ITEM_SQL.map((sql) => ({ sql, params: [id] })));
  return { id, stmts };
}

export function orphanCleanup(): Stmt[] {
  return [
    { sql: 'DELETE FROM authors WHERE id NOT IN (SELECT author_id FROM item_authors)' },
    { sql: 'DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM item_tags)' },
  ];
}

export async function deleteItem(id: string): Promise<void> {
  await batch([
    { sql: 'DELETE FROM items WHERE id = ?', params: [id] },
    { sql: 'DELETE FROM search_index WHERE item_id = ?', params: [id] },
    ...orphanCleanup(),
  ]);
}

export async function deleteAllItems(): Promise<void> {
  await batch([
    { sql: 'DELETE FROM items' },
    { sql: 'DELETE FROM search_index' },
    ...orphanCleanup(),
  ]);
}

/**
 * 管理メモだけを更新するクイック保存（書誌・入手・所蔵などには触れない）。
 * 空文字は NULL にする。検索インデックスも更新する。
 */
export async function updateItemNotes(id: string, notes: string | null): Promise<void> {
  await batch([
    { sql: 'UPDATE items SET notes = ?, updated_at = ? WHERE id = ?', params: [clean(notes), nowIso(), id] },
    ...REINDEX_ITEM_SQL.map((sql) => ({ sql, params: [id] })),
  ]);
}

/** 感想・内容メモだけを更新するクイック保存（他の項目には触れない） */
export async function updateItemReview(id: string, review: string | null): Promise<void> {
  await batch([
    { sql: 'UPDATE items SET review = ?, updated_at = ? WHERE id = ?', params: [clean(review), nowIso(), id] },
    ...REINDEX_ITEM_SQL.map((sql) => ({ sql, params: [id] })),
  ]);
}

export async function touchItem(id: string) {
  await exec('UPDATE items SET updated_at = ? WHERE id = ?', [nowIso(), id]);
}

// ---------------------------------------------------------------- 関連・補助

export async function findByIdentifier(type: string, value: string): Promise<{ id: string; title: string }[]> {
  return query(
    `SELECT DISTINCT i.id, i.title FROM identifiers d JOIN items i ON i.id = d.item_id
     WHERE d.id_type = ? AND d.id_value = ?`,
    [type, value],
  );
}

/** 雑誌JANの雑誌コード（5桁）から、過去に登録した同じ雑誌の情報を引く */
export async function findMagazineByCode(code5: string) {
  return queryOne<Pick<ItemRow, 'series_title' | 'title' | 'publisher' | 'material_type' | 'language'>>(
    `SELECT i.series_title, i.title, i.publisher, i.material_type, i.language
     FROM identifiers d JOIN items i ON i.id = d.item_id
     WHERE d.id_type = 'JAN' AND substr(d.id_value, 5, 5) = ?
     ORDER BY i.updated_at DESC LIMIT 1`,
    [code5],
  );
}

export async function sameSeriesItems(item: ItemRow): Promise<ItemSummary[]> {
  const key = item.series_title || (item.material_type === 'journal' ? item.title : null);
  if (!key) return [];
  return query<ItemSummary>(
    `SELECT i.*, ${AUTHORS_TEXT_SQL} FROM items i
     WHERE i.id <> ? AND (i.series_title = ? OR (i.series_title IS NULL AND i.material_type = 'journal' AND i.title = ?))
     ORDER BY CAST(i.volume AS INTEGER), i.volume, CAST(i.issue AS INTEGER), i.issue LIMIT 100`,
    [item.id, key, key],
  );
}

export async function sameAuthorItems(itemId: string): Promise<(ItemSummary & { via_author: string })[]> {
  return query(
    `SELECT DISTINCT i.*, a.name AS via_author, ${AUTHORS_TEXT_SQL}
     FROM item_authors me
     JOIN item_authors other ON other.author_id = me.author_id AND other.item_id <> me.item_id
     JOIN items i ON i.id = other.item_id
     JOIN authors a ON a.id = me.author_id
     WHERE me.item_id = ?
     ORDER BY a.name, i.published_date LIMIT 60`,
    [itemId],
  );
}

export interface FacetValues {
  locations: string[];
  tags: string[];
  publishers: string[];
  series: string[];
  acquiredFrom: string[];
  authors: string[];
}

export async function getFacets(): Promise<FacetValues> {
  const col = async (sql: string) => (await query<{ v: string }>(sql)).map((r) => r.v);
  const [locations, tags, publishers, series, acquiredFrom, authors] = await Promise.all([
    col(`SELECT DISTINCT location AS v FROM items WHERE location IS NOT NULL AND location <> '' ORDER BY v`),
    col(`SELECT name AS v FROM tags ORDER BY name`),
    col(`SELECT DISTINCT publisher AS v FROM items WHERE publisher IS NOT NULL AND publisher <> '' ORDER BY v`),
    col(`SELECT DISTINCT series_title AS v FROM items WHERE series_title IS NOT NULL AND series_title <> '' ORDER BY v`),
    col(`SELECT DISTINCT acquired_from AS v FROM items WHERE acquired_from IS NOT NULL AND acquired_from <> '' ORDER BY v`),
    col(`SELECT name AS v FROM authors ORDER BY COALESCE(name_kana, name)`),
  ]);
  return { locations, tags, publishers, series, acquiredFrom, authors };
}

// ---------------------------------------------------------------- 統計

export interface Stats {
  total: number;
  totalSpent: number;
  coverCount: number;
  byType: { material_type: string; n: number }[];
  byStatus: { status: string; n: number }[];
  byYear: { y: string; total: number; n: number }[];
  byMonth: { ym: string; total: number; n: number }[];
}

export async function getStats(year?: string): Promise<Stats> {
  const [totals, byType, byStatus, byYear, byMonth] = await Promise.all([
    queryOne<{ total: number; spent: number; covers: number }>(
      `SELECT COUNT(*) AS total, COALESCE(SUM(price), 0) AS spent, COALESCE(SUM(has_local_cover), 0) AS covers FROM items`,
    ),
    query<{ material_type: string; n: number }>(
      `SELECT material_type, COUNT(*) AS n FROM items WHERE status <> 'wishlist' GROUP BY material_type ORDER BY n DESC`,
    ),
    query<{ status: string; n: number }>(`SELECT status, COUNT(*) AS n FROM items GROUP BY status ORDER BY n DESC`),
    query<{ y: string; total: number; n: number }>(
      `SELECT substr(acquired_date, 1, 4) AS y, COALESCE(SUM(price), 0) AS total, COUNT(*) AS n
       FROM items WHERE acquired_date GLOB '[0-9][0-9][0-9][0-9]*' AND status <> 'wishlist'
       GROUP BY y ORDER BY y`,
    ),
    query<{ ym: string; total: number; n: number }>(
      `SELECT substr(acquired_date, 1, 7) AS ym, COALESCE(SUM(price), 0) AS total, COUNT(*) AS n
       FROM items WHERE acquired_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]*' AND status <> 'wishlist'
         AND (? IS NULL OR substr(acquired_date, 1, 4) = ?)
       GROUP BY ym ORDER BY ym`,
      [year ?? null, year ?? null],
    ),
  ]);
  return {
    total: totals?.total ?? 0,
    totalSpent: totals?.spent ?? 0,
    coverCount: totals?.covers ?? 0,
    byType,
    byStatus,
    byYear,
    byMonth,
  };
}

// ---------------------------------------------------------------- 重複チェック

export interface DuplicateGroup {
  id_type: string;
  id_value: string;
  items: { id: string; title: string; volume: string | null; issue: string | null }[];
}

export async function findDuplicates(): Promise<DuplicateGroup[]> {
  const rows = await query<{ id_type: string; id_value: string; id: string; title: string; volume: string | null; issue: string | null }>(
    `WITH dup AS (
       SELECT id_type, id_value FROM identifiers
       WHERE id_type IN ('ISBN', 'NCID')
       GROUP BY id_type, id_value HAVING COUNT(DISTINCT item_id) > 1
     )
     SELECT d.id_type, d.id_value, i.id, i.title, i.volume, i.issue
     FROM dup d JOIN identifiers x ON x.id_type = d.id_type AND x.id_value = d.id_value
     JOIN items i ON i.id = x.item_id
     ORDER BY d.id_type, d.id_value, i.created_at`,
  );
  const map = new Map<string, DuplicateGroup>();
  for (const r of rows) {
    const key = `${r.id_type}:${r.id_value}`;
    if (!map.has(key)) map.set(key, { id_type: r.id_type, id_value: r.id_value, items: [] });
    map.get(key)!.items.push({ id: r.id, title: r.title, volume: r.volume, issue: r.issue });
  }
  return [...map.values()];
}

// ---------------------------------------------------------------- エクスポート用

export interface ExportRow extends ItemRow {
  authors_json: string | null;
  identifiers_json: string | null;
  tags_json: string | null;
}

export async function exportAllRows(): Promise<ExportRow[]> {
  return query<ExportRow>(
    `SELECT i.*,
      (SELECT json_group_array(json_object('name', a.name, 'name_kana', a.name_kana, 'role', ia.role))
         FROM (SELECT * FROM item_authors WHERE item_id = i.id ORDER BY sort_order) ia
         JOIN authors a ON a.id = ia.author_id) AS authors_json,
      (SELECT json_group_array(json_object('id_type', id_type, 'id_value', id_value))
         FROM identifiers WHERE item_id = i.id) AS identifiers_json,
      (SELECT json_group_array(t.name) FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = i.id) AS tags_json
     FROM items i ORDER BY i.created_at`,
  );
}

/** 共有・出力の対象指定 */
export type ExportScope =
  | { kind: 'all' }
  | { kind: 'filter'; filter: ItemFilter }
  | { kind: 'ids'; ids: string[] };

/** 共有・出力用：件数制限なしで、著者・識別子・タグ付きの行を取得する */
export async function exportRowsFor(scope: ExportScope, sort: NonNullable<ItemFilter['sort']> = 'title'): Promise<ExportRow[]> {
  let where: string[] = [];
  let params: Param[] = [];
  let order = SORTS[sort];
  if (scope.kind === 'filter') {
    ({ where, params } = filterConditions(scope.filter));
    order = SORTS[scope.filter.sort ?? 'updated'];
  } else if (scope.kind === 'ids') {
    if (scope.ids.length === 0) return [];
    where = [`i.id IN (${scope.ids.map(() => '?').join(',')})`];
    params = [...scope.ids];
  }
  return query<ExportRow>(
    `SELECT i.*,
      (SELECT json_group_array(json_object('name', a.name, 'name_kana', a.name_kana, 'role', ia.role))
         FROM (SELECT * FROM item_authors WHERE item_id = i.id ORDER BY sort_order) ia
         JOIN authors a ON a.id = ia.author_id) AS authors_json,
      (SELECT json_group_array(json_object('id_type', id_type, 'id_value', id_value))
         FROM identifiers WHERE item_id = i.id) AS identifiers_json,
      (SELECT json_group_array(t.name) FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = i.id) AS tags_json
     FROM items i ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`,
    params,
  );
}