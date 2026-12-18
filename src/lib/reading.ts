/** 読書記録まわりの小さな部品（日付・期限・下書き変換・蔵書へのコピー） */
import type { BibCandidate } from '../api/types';
import { getReadingLogCover } from '../db/readingRepo';
import type { Identifier, ItemAuthor, ItemDraft, MaterialType, ReadingLog, ReadingLogDraft } from '../types';
import { emptyDraft, guessLanguage } from './draft';
import { todayIso } from './format';

export function emptyLogDraft(material_type: MaterialType = 'book'): ReadingLogDraft {
  return {
    material_type,
    title: '',
    subtitle: null,
    title_kana: null,
    authors: null,
    publisher: null,
    published_date: null,
    series_title: null,
    volume: null,
    issue: null,
    isbn: null,
    issn: null,
    ncid: null,
    ndl_id: null,
    other_id: null,
    cover_url: null,
    reading_status: 'borrowing',
    library_name: null,
    call_number: null,
    borrowed_date: todayIso(),
    due_date: null,
    returned_date: null,
    rating: null,
    review: null,
    tags: [],
    source_item_id: null,
  };
}

export function draftFromLog(l: ReadingLog): ReadingLogDraft {
  const { created_at: _c, updated_at: _u, has_local_cover: _h, ...rest } = l;
  return { ...rest };
}

/** 書誌APIの候補を読書記録の下書きへ反映（借用・感想の入力内容は維持） */
export function applyCandidateToLog(base: ReadingLogDraft, c: BibCandidate): ReadingLogDraft {
  const pick = <T,>(v: T | null | undefined, fallback: T): T => (v === undefined || v === null || v === '' ? fallback : v);
  const id = (type: string) => c.identifiers.find((i) => i.id_type === type)?.id_value ?? null;
  const other = c.identifiers.find((i) => !['ISBN', 'ISSN', 'NCID', 'NDL'].includes(i.id_type));
  return {
    ...base,
    material_type: c.material_type ?? base.material_type,
    title: c.title || base.title,
    subtitle: pick(c.subtitle, base.subtitle),
    title_kana: pick(c.title_kana, base.title_kana),
    authors: c.authors.length ? c.authors.map((a) => a.name).join('、') : base.authors,
    publisher: pick(c.publisher, base.publisher),
    published_date: pick(c.published_date, base.published_date),
    series_title: pick(c.series_title, base.series_title),
    volume: pick(c.volume, base.volume),
    issue: pick(c.issue, base.issue),
    isbn: pick(id('ISBN'), base.isbn),
    issn: pick(id('ISSN'), base.issn),
    ncid: pick(id('NCID'), base.ncid),
    ndl_id: pick(id('NDL'), base.ndl_id),
    other_id: pick(other?.id_value ?? null, base.other_id),
    cover_url: pick(c.cover_url, base.cover_url),
  };
}

// ---------------------------------------------------------------- 日付

/** 「2026/12/1」「2026年12月1日」「２０２６．１２」などを YYYY-MM-DD / YYYY-MM に整える（判断できなければそのまま） */
export function normalizeDateInput(s: string): string {
  const t = s.normalize('NFKC').trim();
  const m = t.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2})\s*日?)?$/);
  if (!m) return t;
  const p = (n: string) => n.padStart(2, '0');
  return m[3] ? `${m[1]}-${p(m[2])}-${p(m[3])}` : `${m[1]}-${p(m[2])}`;
}

function parseFullDate(s: string | null): Date | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const DAY = 86_400_000;

function todayDate(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** 期間の表示：「2026-12-01 〜 2026-12-14」「2026-12-01 〜 借用中」 */
export function periodText(l: Pick<ReadingLog, 'borrowed_date' | 'returned_date' | 'reading_status'>): string {
  const from = l.borrowed_date ?? '日付なし';
  const to = l.returned_date ?? (l.reading_status === 'borrowing' ? '借用中' : l.reading_status === 'paused' ? '中断' : '');
  return `${from} 〜${to ? ' ' + to : ''}`;
}

/** 借りていた日数の目安（両端が年月日で入力されているときだけ。借用中は今日まで） */
export function borrowDays(l: Pick<ReadingLog, 'borrowed_date' | 'returned_date' | 'reading_status'>): number | null {
  const a = parseFullDate(l.borrowed_date);
  if (!a) return null;
  const b = l.returned_date ? parseFullDate(l.returned_date) : l.reading_status === 'borrowing' ? todayDate() : null;
  if (!b) return null;
  const n = Math.round((b.getTime() - a.getTime()) / DAY) + 1;
  return n >= 1 ? n : null;
}

export interface DueInfo {
  kind: 'overdue' | 'today' | 'soon';
  text: string;
}

/** 借用中で返却期限が近い（3日以内）・過ぎているときの警告 */
export function dueInfo(l: Pick<ReadingLog, 'reading_status' | 'due_date'>): DueInfo | null {
  if (l.reading_status !== 'borrowing') return null;
  const due = parseFullDate(l.due_date);
  if (!due) return null;
  const diff = Math.round((due.getTime() - todayDate().getTime()) / DAY);
  if (diff < 0) return { kind: 'overdue', text: `返却期限を${-diff}日過ぎています` };
  if (diff === 0) return { kind: 'today', text: '今日が返却期限です' };
  if (diff <= 3) return { kind: 'soon', text: `返却期限まであと${diff}日` };
  return null;
}

// ---------------------------------------------------------------- 識別子・リンク

export function logIdentifiers(l: Pick<ReadingLog, 'isbn' | 'issn' | 'ncid' | 'ndl_id' | 'other_id'>): Identifier[] {
  const out: Identifier[] = [];
  if (l.isbn) out.push({ id_type: 'ISBN', id_value: l.isbn });
  if (l.issn) out.push({ id_type: 'ISSN', id_value: l.issn });
  if (l.ncid) out.push({ id_type: 'NCID', id_value: l.ncid });
  if (l.ndl_id) out.push({ id_type: 'NDL', id_value: l.ndl_id });
  if (l.other_id) out.push({ id_type: /^10\.\d{4,}\//.test(l.other_id) ? 'DOI' : 'OTHER', id_value: l.other_id });
  return out;
}

// ---------------------------------------------------------------- 蔵書へコピー登録

function splitAuthors(s: string | null): ItemAuthor[] {
  if (!s) return [];
  return s
    .split(/[、,;；\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((name) => ({ name, role: '著' }));
}

/** 読書記録から蔵書の下書きを作る（書誌と表紙を引き継ぐ。感想は withReview のときだけ） */
export async function logToItemDraft(l: ReadingLog, withReview: boolean): Promise<ItemDraft> {
  const d = emptyDraft(l.material_type);
  const cover = l.has_local_cover ? await getReadingLogCover(l.id) : null;
  return {
    ...d,
    title: l.title,
    language: guessLanguage(l.title) ?? d.language,
    subtitle: l.subtitle,
    title_kana: l.title_kana,
    publisher: l.publisher,
    published_date: l.published_date,
    series_title: l.series_title,
    volume: l.volume,
    issue: l.issue,
    cover_url: l.cover_url,
    authors: splitAuthors(l.authors),
    identifiers: logIdentifiers(l),
    tags: [...l.tags],
    review: withReview ? l.review : null,
    coverBlob: cover ? new Blob([cover.image_blob as BlobPart], { type: cover.mime_type }) : undefined,
  };
}
