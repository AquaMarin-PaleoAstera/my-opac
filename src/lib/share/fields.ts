/** 共有・出力で選べる項目の定義とプリセット */
import type { ExportRow } from '../../db/repo';
import { MATERIAL_TYPES, ACQUISITION_TYPES, STATUSES, type Identifier, type ItemAuthor } from '../../types';
import { volIssue, yen } from '../format';
import { getAppName } from '../appName';

/** リストタイトル未入力時の既定タイトル（現在のアプリ名を使う） */
export function defaultListTitle(): string {
  return `${getAppName()} 蔵書リスト`;
}

/** 出力物のフッター等に入れるクレジット */
export function creditText(): string {
  return `${getAppName()} ・ 作成日 ${new Date().toLocaleDateString('ja-JP')}`;
}

export interface ShareRow {
  raw: ExportRow;
  authors: ItemAuthor[];
  identifiers: Identifier[];
  tags: string[];
  custom: Record<string, string>;
}

function parseArr<T>(s: string | null): T[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function toShareRow(r: ExportRow): ShareRow {
  let custom: Record<string, string> = {};
  try {
    const o = JSON.parse(r.custom_json || '{}');
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      for (const [k, v] of Object.entries(o)) custom[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
  } catch {
    custom = {};
  }
  return {
    raw: r,
    authors: parseArr<ItemAuthor>(r.authors_json),
    identifiers: parseArr<Identifier>(r.identifiers_json),
    tags: parseArr<string>(r.tags_json),
    custom,
  };
}

export type FieldKey =
  | 'material_type' | 'title' | 'subtitle' | 'authors' | 'publisher' | 'published_date' | 'series' | 'volume' | 'event_info'
  | 'isbn' | 'issn' | 'ncid' | 'ndl' | 'tags'
  | 'status' | 'location'
  | 'acquisition_type' | 'acquired_date' | 'acquired_from' | 'price' | 'lent_to' | 'notes' | 'custom'
  | 'review';

export type FieldGroup = 'bib' | 'id' | 'own' | 'review' | 'private';

export interface FieldDef {
  key: FieldKey;
  label: string;
  group: FieldGroup;
  /** Excel の列幅（文字数） */
  width: number;
  get(r: ShareRow): string;
}

export const GROUP_LABELS: Record<FieldGroup, string> = {
  bib: '書誌情報',
  id: '識別子・タグ',
  own: '所蔵情報',
  review: '感想・内容メモ（公開前に内容を確認）',
  private: '入手・個人情報（公開注意）',
};

const ids = (r: ShareRow, type: string) => r.identifiers.filter((i) => i.id_type === type).map((i) => i.id_value).join(' ');

export const FIELDS: FieldDef[] = [
  { key: 'material_type', label: '資料種別', group: 'bib', width: 12, get: (r) => MATERIAL_TYPES[r.raw.material_type] ?? r.raw.material_type },
  { key: 'title', label: 'タイトル', group: 'bib', width: 40, get: (r) => r.raw.title },
  { key: 'subtitle', label: 'サブタイトル', group: 'bib', width: 28, get: (r) => r.raw.subtitle ?? '' },
  {
    key: 'authors', label: '著者・編者', group: 'bib', width: 26,
    get: (r) => r.authors.map((a) => (a.role && a.role !== '著' ? `${a.name}（${a.role}）` : a.name)).join('、'),
  },
  { key: 'publisher', label: '出版社', group: 'bib', width: 20, get: (r) => r.raw.publisher ?? '' },
  { key: 'published_date', label: '出版年', group: 'bib', width: 11, get: (r) => r.raw.published_date ?? '' },
  { key: 'series', label: 'シリーズ・誌名', group: 'bib', width: 22, get: (r) => r.raw.series_title ?? '' },
  { key: 'volume', label: '巻号', group: 'bib', width: 10, get: (r) => volIssue(r.raw) },
  { key: 'event_info', label: 'イベント情報', group: 'bib', width: 24, get: (r) => r.raw.event_info ?? '' },
  { key: 'isbn', label: 'ISBN', group: 'id', width: 16, get: (r) => ids(r, 'ISBN') },
  { key: 'issn', label: 'ISSN', group: 'id', width: 11, get: (r) => ids(r, 'ISSN') },
  { key: 'ncid', label: 'NCID', group: 'id', width: 13, get: (r) => ids(r, 'NCID') },
  { key: 'ndl', label: 'NDL ID', group: 'id', width: 13, get: (r) => ids(r, 'NDL') },
  { key: 'tags', label: 'タグ', group: 'id', width: 22, get: (r) => r.tags.join(' / ') },
  { key: 'status', label: '所蔵ステータス', group: 'own', width: 13, get: (r) => STATUSES[r.raw.status] ?? r.raw.status },
  { key: 'location', label: '配架場所', group: 'own', width: 16, get: (r) => r.raw.location ?? '' },
  { key: 'review', label: '感想・内容メモ', group: 'review', width: 50, get: (r) => r.raw.review ?? '' },
  { key: 'acquisition_type', label: '入手区分', group: 'private', width: 12, get: (r) => (r.raw.acquisition_type ? ACQUISITION_TYPES[r.raw.acquisition_type] ?? r.raw.acquisition_type : '') },
  { key: 'acquired_date', label: '入手日', group: 'private', width: 12, get: (r) => r.raw.acquired_date ?? '' },
  { key: 'acquired_from', label: '入手先', group: 'private', width: 18, get: (r) => r.raw.acquired_from ?? '' },
  { key: 'price', label: '購入金額', group: 'private', width: 11, get: (r) => (r.raw.price === null ? '' : yen(r.raw.price, r.raw.currency ?? 'JPY')) },
  { key: 'lent_to', label: '貸出先', group: 'private', width: 14, get: (r) => r.raw.lent_to ?? '' },
  { key: 'notes', label: '管理メモ', group: 'private', width: 36, get: (r) => r.raw.notes ?? '' },
  { key: 'custom', label: 'カスタム項目', group: 'private', width: 28, get: (r) => Object.entries(r.custom).map(([k, v]) => `${k}: ${v}`).join(' / ') },
];

export const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, FieldDef>;

const PUBLIC: FieldKey[] = ['material_type', 'title', 'subtitle', 'authors', 'publisher', 'published_date', 'series', 'volume', 'event_info', 'isbn', 'issn', 'ncid', 'ndl', 'tags'];
const SEMINAR: FieldKey[] = [...PUBLIC, 'status', 'location'];

export type PresetId = 'public' | 'seminar' | 'all';

export const PRESETS: { id: PresetId; label: string; desc: string; keys: FieldKey[] }[] = [
  { id: 'public', label: '外部・SNS公開用', desc: '書誌情報＋タグのみ。金額・入手先・配架場所・貸出先・メモ・感想は出力しません（感想は必要なときだけONに）', keys: PUBLIC },
  { id: 'seminar', label: 'ゼミ・身内共有用', desc: '書誌情報＋タグ＋所蔵ステータス＋配架場所（金額・入手先・メモ・感想はOFF）', keys: SEMINAR },
  { id: 'all', label: '全項目（バックアップ用）', desc: 'すべての項目を出力します', keys: FIELDS.map((f) => f.key) },
];

/** 出力順は FIELDS の定義順に固定する */
export function orderedFields(keys: Set<FieldKey>): FieldDef[] {
  return FIELDS.filter((f) => keys.has(f.key) || f.key === 'title');
}

export function hasPrivateFields(keys: Set<FieldKey>): boolean {
  return FIELDS.some((f) => f.group === 'private' && keys.has(f.key));
}

export function fileStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

export function safeFileName(s: string): string {
  return (s.trim() || defaultListTitle()).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
}
