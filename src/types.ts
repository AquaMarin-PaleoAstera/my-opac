export type MaterialType = 'book' | 'journal' | 'catalog' | 'doujin' | 'offprint' | 'other';
export type AcquisitionType = 'new' | 'used' | 'gift' | 'society' | 'complimentary' | 'other';
export type ItemStatus = 'owned' | 'lent' | 'wishlist' | 'disposed';
export type IdType = 'ISBN' | 'ISSN' | 'NCID' | 'NDL' | 'DOI' | 'JAN' | 'OTHER';

export const MATERIAL_TYPES: Record<MaterialType, string> = {
  book: '一般書籍',
  journal: '学会誌・雑誌',
  catalog: '展示図録',
  doujin: '同人誌',
  offprint: '抜刷',
  other: 'その他',
};

export const ACQUISITION_TYPES: Record<AcquisitionType, string> = {
  new: '新品購入',
  used: '古書購入',
  gift: '寄贈・贈呈',
  society: '学会配布',
  complimentary: '献本・頒布',
  other: 'その他',
};

export const STATUSES: Record<ItemStatus, string> = {
  owned: '所蔵',
  lent: '貸出中',
  wishlist: 'ほしい',
  disposed: '処分済',
};

export const ID_TYPES: IdType[] = ['ISBN', 'ISSN', 'NCID', 'NDL', 'DOI', 'JAN', 'OTHER'];

export const AUTHOR_ROLES = ['著', '編', '監修', '訳', '絵', '写真', '解説'];

/** items テーブルの1行 */
export interface ItemRow {
  id: string;
  material_type: MaterialType;
  title: string;
  subtitle: string | null;
  title_kana: string | null;
  publisher: string | null;
  published_date: string | null;
  edition: string | null;
  extent: string | null;
  language: string | null;
  series_title: string | null;
  volume: string | null;
  issue: string | null;
  event_info: string | null;
  acquisition_type: AcquisitionType | null;
  acquired_date: string | null;
  acquired_from: string | null;
  price: number | null;
  currency: string | null;
  list_price: number | null;
  status: ItemStatus;
  location: string | null;
  lent_to: string | null;
  ndc: string | null;
  /** 管理メモ（購入時の状況・本の状態・保管の補足など） */
  notes: string | null;
  /** 感想・内容メモ（感想・要約・引用など。管理メモとは別列） */
  review: string | null;
  cover_url: string | null;
  has_local_cover: number;
  custom_json: string;
  created_at: string;
  updated_at: string;
}

export interface Identifier {
  id_type: IdType | string;
  id_value: string;
}

export interface ItemAuthor {
  name: string;
  name_kana?: string | null;
  role: string;
}

/** 一覧表示用（著者を連結済み） */
export interface ItemSummary extends ItemRow {
  authors_text: string | null;
}

/** 詳細・編集用の完全なレコード */
export interface ItemFull extends ItemRow {
  identifiers: Identifier[];
  authors: ItemAuthor[];
  tags: string[];
}

/** 編集フォームで扱う値 */
export type ItemDraft = Omit<ItemFull, 'id' | 'created_at' | 'updated_at' | 'has_local_cover'> & {
  id?: string;
  /** 新しく設定する表紙（null=削除、undefined=変更なし） */
  coverBlob?: Blob | null;
};

export interface ItemFilter {
  q?: string;
  material_type?: string;
  status?: string;
  location?: string;
  tag?: string;
  sort?: 'updated' | 'title' | 'published' | 'acquired';
  limit?: number;
}

// ---------------------------------------------------------------- 読書記録（蔵書とは別テーブル）

export type ReadingStatus = 'borrowing' | 'finished' | 'paused';

export const READING_STATUSES: Record<ReadingStatus, string> = {
  borrowing: '借用中・読書中',
  finished: '読了・返却済',
  paused: '中断・未読了',
};

/** reading_logs テーブルの1行 */
export interface ReadingLogRow {
  id: string;
  material_type: MaterialType;
  title: string;
  subtitle: string | null;
  title_kana: string | null;
  authors: string | null;
  publisher: string | null;
  published_date: string | null;
  series_title: string | null;
  volume: string | null;
  issue: string | null;
  isbn: string | null;
  issn: string | null;
  ncid: string | null;
  ndl_id: string | null;
  other_id: string | null;
  cover_url: string | null;
  has_local_cover: number;
  reading_status: ReadingStatus;
  library_name: string | null;
  call_number: string | null;
  borrowed_date: string | null;
  due_date: string | null;
  returned_date: string | null;
  rating: number | null;
  review: string | null;
  /** JSON 配列の文字列 */
  tags: string;
  source_item_id: string | null;
  created_at: string;
  updated_at: string;
}

/** 画面で扱う読書記録（タグは配列に展開済み） */
export interface ReadingLog extends Omit<ReadingLogRow, 'tags'> {
  tags: string[];
}

export type ReadingLogDraft = Omit<ReadingLog, 'id' | 'created_at' | 'updated_at' | 'has_local_cover'> & {
  id?: string;
  /** 新しく設定する表紙（null=削除、undefined=変更なし） */
  coverBlob?: Blob | null;
};

export interface ReadingLogFilter {
  q?: string;
  status?: string;
  library?: string;
  sort?: 'borrowed_desc' | 'borrowed_asc' | 'returned_desc' | 'created_desc' | 'rating_desc';
  limit?: number;
}
