/**
 * SQLite スキーマとマイグレーション（PRAGMA user_version で管理）
 *
 * ■ スキーマを変更するときのルール（既存利用者の .sqlite を安全に開き続けるため）
 *   1. 既存の MIGRATIONS の SQL は絶対に書き換えない。必ず末尾に新しい番号を「追加」する。
 *   2. 変更は追加的に（ADD COLUMN / CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS）。
 *      列の削除・型変更が必要なら「新テーブル作成 → コピー → 入れ替え」を1つのマイグレーション内で行う。
 *   3. DB_SCHEMA_VERSION は MIGRATIONS の最大番号から自動で決まる。
 * 各マイグレーションは1件ずつトランザクション内で実行され、失敗すると直前の状態に戻る（worker.ts の migrate）。
 * アプリより新しいスキーマのファイルは、壊さないよう読み込みを拒否する。
 */

/** .sqlite ファイルが本アプリのものであることを示す識別子（PRAGMA application_id、"OPAC" の ASCII） */
export const APPLICATION_ID = 0x4f504143;

export interface Migration {
  version: number;
  description: string;
  sql: string;
}

const CORE_SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS items (
  id                TEXT PRIMARY KEY,
  material_type     TEXT NOT NULL DEFAULT 'book',
  title             TEXT NOT NULL,
  subtitle          TEXT,
  title_kana        TEXT,
  publisher         TEXT,
  published_date    TEXT,
  edition           TEXT,
  extent            TEXT,
  language          TEXT DEFAULT 'ja',
  series_title      TEXT,
  volume            TEXT,
  issue             TEXT,
  event_info        TEXT,
  acquisition_type  TEXT,
  acquired_date     TEXT,
  acquired_from     TEXT,
  price             INTEGER,
  currency          TEXT DEFAULT 'JPY',
  list_price        INTEGER,
  status            TEXT DEFAULT 'owned',
  location          TEXT,
  lent_to           TEXT,
  ndc               TEXT,
  notes             TEXT,
  cover_url         TEXT,
  has_local_cover   INTEGER DEFAULT 0,
  custom_json       TEXT DEFAULT '{}',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS identifiers (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id   TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  id_type   TEXT NOT NULL,
  id_value  TEXT NOT NULL,
  UNIQUE(item_id, id_type, id_value)
);

CREATE TABLE IF NOT EXISTS authors (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL UNIQUE,
  name_kana TEXT
);

CREATE TABLE IF NOT EXISTS item_authors (
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  role       TEXT DEFAULT '著',
  sort_order INTEGER DEFAULT 0,
  PRIMARY KEY (item_id, author_id, role)
);

CREATE TABLE IF NOT EXISTS tags (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS item_tags (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, tag_id)
);

CREATE TABLE IF NOT EXISTS covers (
  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  mime_type  TEXT NOT NULL DEFAULT 'image/webp',
  image_blob BLOB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_type_status ON items(material_type, status);
CREATE INDEX IF NOT EXISTS idx_items_series_vol  ON items(series_title, volume, issue);
CREATE INDEX IF NOT EXISTS idx_identifiers_lookup ON identifiers(id_type, id_value);
CREATE INDEX IF NOT EXISTS idx_item_authors_author ON item_authors(author_id);
CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag_id);

-- 日本語横断検索用の全文検索インデックス（trigram）。
-- 3文字以上は MATCH、1〜2文字は LIKE で同じ本文を走査して漏れなくヒットさせる。
CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
  item_id UNINDEXED,
  body,
  tokenize = 'trigram'
);
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, description: '初期スキーマ（資料・識別子・著者・タグ・書影・全文検索）', sql: CORE_SCHEMA },
  {
    version: 2,
    description: 'ファイル識別子とスキーマ履歴テーブルを追加',
    sql: /* sql */ `
CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
PRAGMA application_id = ${APPLICATION_ID};
`,
  },
];

export const DB_SCHEMA_VERSION = Math.max(...MIGRATIONS.map((m) => m.version));

/** どのバージョンでも必ず存在すべきオブジェクト（他ツールで編集され FTS 等が欠けたファイルの補修用。冪等） */
export const ENSURE_CORE_SQL = CORE_SCHEMA;

/**
 * 1資料分の検索本文を再構築するSQL。
 * opac_norm() はワーカー内で登録するJS関数（NFKC正規化＋小文字化）。
 * トリガーではなくアプリ側から呼ぶため、書き出した .sqlite は素のSQLiteでそのまま開ける。
 */
export const REINDEX_BODY_SELECT = /* sql */ `
SELECT i.id, opac_norm(concat_ws(' ',
  i.title, i.subtitle, i.title_kana, i.publisher, i.published_date, i.edition,
  i.series_title, i.volume, i.issue, i.event_info, i.acquired_from, i.location,
  i.lent_to, i.ndc, i.notes, i.custom_json,
  (SELECT group_concat(a.name || ' ' || coalesce(a.name_kana, ''), ' ')
     FROM item_authors ia JOIN authors a ON a.id = ia.author_id WHERE ia.item_id = i.id),
  (SELECT group_concat(t.name, ' ')
     FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = i.id),
  (SELECT group_concat(id_type || ' ' || id_value, ' ') FROM identifiers WHERE item_id = i.id)
))
FROM items i`;

export const REINDEX_ITEM_SQL = [
  `DELETE FROM search_index WHERE item_id = ?`,
  `INSERT INTO search_index(item_id, body) ${REINDEX_BODY_SELECT} WHERE i.id = ?`,
];

export const REINDEX_ALL_SQL = [
  `DELETE FROM search_index`,
  `INSERT INTO search_index(item_id, body) ${REINDEX_BODY_SELECT}`,
];
