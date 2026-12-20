/**
 * CSV / Excel（.xlsx）の取り込み。
 *
 * - このアプリで書き出した CSV・Excel（共有画面の Excel を含む）をそのまま読める
 * - 自分で作った表でも、1行目付近に「タイトル」「著者」「ISBN」などの見出しがあれば読める
 * - 見出しは表記ゆれ（「書名」「出版社/出版者」など）を吸収して列を対応づける
 * - 種別・状態などは日本語表示名（「一般書籍」「所蔵」）と内部コード（book / owned）のどちらでも可
 */
import { batch, query } from '../db/client';
import { buildItemSave, getItem, orphanCleanup, type Stmt } from '../db/repo';
import { buildReadingLogSave, getReadingLog } from '../db/readingRepo';
import { draftFromItem, emptyDraft, guessLanguage } from './draft';
import { draftFromLog, emptyLogDraft, normalizeDateInput } from './reading';
import { normalizeIsbn, digitsOnly } from './isbn';
import {
  ACQUISITION_TYPES, MATERIAL_TYPES, READING_STATUSES, STATUSES,
  type Identifier, type ItemAuthor, type ItemDraft, type ReadingLogDraft,
} from '../types';

export type ImportKind = 'items' | 'reading';
export type Cell = string | number | boolean | Date | null | undefined;

// ---------------------------------------------------------------- ファイルを表（2次元配列）として読む

export interface RawSheet {
  name: string;
  rows: Cell[][];
}

export class ImportFileError extends Error {}

export async function readTableFile(file: File): Promise<RawSheet[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    try {
      const sheets = await readXlsxFile(file);
      return sheets.map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }));
    } catch {
      throw new ImportFileError('Excelファイルを読み込めませんでした。ファイルが壊れていないか、パスワードが掛かっていないか確認してください。');
    }
  }
  if (name.endsWith('.xls')) {
    throw new ImportFileError('古いExcel形式（.xls）は読み込めません。Excelで「名前を付けて保存」→「Excelブック（.xlsx）」で保存し直してから選んでください。');
  }
  if (name.endsWith('.numbers') || name.endsWith('.ods')) {
    throw new ImportFileError('この形式は読み込めません。表計算アプリで CSV か Excel（.xlsx）として書き出してから選んでください。');
  }
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  return [{ name: file.name, rows: parseCsv(text) }];
}

/** UTF-8（BOM有無）を優先し、壊れていれば Shift_JIS（古いExcelのCSV）として読む */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** RFC 4180 準拠の CSV パーサ（改行・カンマ・"" を含むセルに対応）。区切りはカンマ／タブを自動判定 */
export function parseCsv(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/\r?\n/) >>> 0 || text.length);
  const delim = !firstLine.includes(',') && firstLine.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- 見出しと項目の対応

interface FieldSpec {
  key: string;
  label: string;
  aliases: string[];
}

function f(key: string, label: string, ...aliases: string[]): FieldSpec {
  return { key, label, aliases: [label, key, ...aliases] };
}

export const ITEM_FIELDS: FieldSpec[] = [
  f('id', 'ID'),
  f('material_type', '資料種別', '種別', '資料区分'),
  f('title', 'タイトル', '書名', '題名', '資料名', 'title', '本のタイトル'),
  f('subtitle', 'サブタイトル', '副題', '副書名', 'サブタイトル・特集名', '特集名'),
  f('title_kana', 'タイトルヨミ', 'ヨミ', '書名ヨミ', 'よみ', 'タイトルよみ', 'フリガナ'),
  f('authors', '著者', '著者・編者', '著者名', '著編者', '作者', 'author', 'authors', '編著者'),
  f('publisher', '出版者', '出版社', '発行者', '発行所', 'publisher'),
  f('published_date', '出版日', '出版年', '出版年月', '刊行年', '発行日', '発行年', '出版年月日', 'published'),
  f('edition', '版', '版表示'),
  f('extent', '形態', 'ページ数', '大きさ'),
  f('language', '言語', 'language'),
  f('series_title', 'シリーズ・誌名', 'シリーズ', 'シリーズ名', '誌名', '雑誌名', '叢書名'),
  f('volume_issue', '巻号'),
  f('volume', '巻'),
  f('issue', '号'),
  f('event_info', 'イベント・会期', 'イベント情報', '会期', '展覧会'),
  f('isbn', 'ISBN', 'ISBN13', 'ISBN10', 'ISBNコード'),
  f('issn', 'ISSN'),
  f('ncid', 'NCID', 'CiNii', 'NACSISCAT'),
  f('ndl', 'NDL ID', 'NDL', 'NDL書誌ID', '全国書誌番号', 'JP番号'),
  f('doi', 'DOI'),
  f('jan', 'JAN', 'JANコード', 'バーコード'),
  f('other_ids', 'その他ID', 'その他の識別子'),
  f('acquisition_type', '入手区分', '入手方法'),
  f('acquired_date', '入手日', '購入日', '受入日'),
  f('acquired_from', '入手先', '購入先', '購入店'),
  f('price', '支払額', '購入金額', '購入価格', '価格', '金額'),
  f('currency', '通貨'),
  f('list_price', '定価', '本体価格'),
  f('status', '状態', '所蔵ステータス', 'ステータス', '所蔵状態'),
  f('location', '配架場所', '保管場所', '場所', '置き場所'),
  f('lent_to', '貸出先', '貸した相手'),
  f('ndc', 'NDC', '分類', '日本十進分類'),
  f('tags', 'タグ', 'キーワード', 'tags'),
  f('notes', 'メモ', '管理メモ', '備考', '自由メモ', 'notes'),
  f('review', '感想・内容メモ', '感想', '内容メモ', 'レビュー', 'review'),
  f('cover_url', '書影URL', '表紙URL', '表紙画像URL', '書影'),
  f('custom', 'カスタム項目'),
];

export const READING_FIELDS: FieldSpec[] = [
  f('id', 'ID'),
  f('title', 'タイトル', '書名', '題名', '資料名', 'title'),
  f('subtitle', 'サブタイトル', '副題', '副書名'),
  f('title_kana', 'タイトルヨミ', 'ヨミ', '書名ヨミ', 'フリガナ'),
  f('authors', '著者・編者', '著者', '著者名', '著編者', '作者', 'author', 'authors'),
  f('publisher', '出版者', '出版社', '発行者', 'publisher'),
  f('published_date', '出版日', '出版年', '刊行年', '発行日'),
  f('material_type', '資料種別', '種別'),
  f('series_title', 'シリーズ・誌名', 'シリーズ', '誌名'),
  f('volume_issue', '巻号'),
  f('volume', '巻'),
  f('issue', '号'),
  f('isbn', 'ISBN', 'ISBN13', 'ISBN10'),
  f('issn', 'ISSN'),
  f('ncid', 'NCID'),
  f('ndl_id', 'NDL書誌ID', 'NDL ID', 'NDL'),
  f('other_id', 'その他ID'),
  f('reading_status', '状況', '状態', '読書状況', 'ステータス'),
  f('library_name', '収蔵館・借りた場所', '収蔵館', '借りた場所', '図書館', '所蔵館', '借りた図書館'),
  f('call_number', '請求記号'),
  f('borrowed_date', '借りた日', '貸出日', '借用日', '借りた日付', '読み始めた日', '開始日'),
  f('due_date', '返却期限', '返却予定日', '期限'),
  f('returned_date', '返却日・読了日', '返却日', '読了日', '読み終えた日', '終了日'),
  f('rating', '評価', '星', 'rating'),
  f('tags', 'タグ', 'キーワード'),
  f('review', '感想・内容メモ', '感想', 'メモ', 'レビュー', 'review'),
  f('cover_url', '書影URL', '表紙URL'),
];

/** 見出しの表記ゆれを吸収するための正規化（全角半角・空白・中黒・括弧を無視） */
function normHeader(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s・･/／()（）「」『』\[\]【】_\-:：*＊]/g, '');
}

function fieldsOf(kind: ImportKind) {
  return kind === 'items' ? ITEM_FIELDS : READING_FIELDS;
}

function aliasMap(kind: ImportKind): Map<string, FieldSpec> {
  const m = new Map<string, FieldSpec>();
  for (const fs of fieldsOf(kind)) for (const a of fs.aliases) if (!m.has(normHeader(a))) m.set(normHeader(a), fs);
  return m;
}

function cellText(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getUTCFullYear()}-${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}`;
  }
  if (typeof v === 'boolean') return v ? '1' : '';
  return String(v).trim();
}

interface HeaderMatch {
  headerRow: number;
  /** 列番号 → 項目キー（対応しない列は null） */
  columns: (FieldSpec | null)[];
  matched: number;
}

function findHeader(rows: Cell[][], kind: ImportKind): HeaderMatch | null {
  const map = aliasMap(kind);
  let best: HeaderMatch | null = null;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const seen = new Set<string>();
    const columns = (rows[i] ?? []).map((c) => {
      const spec = map.get(normHeader(cellText(c)));
      if (!spec || seen.has(spec.key)) return null;
      seen.add(spec.key);
      return spec;
    });
    if (!seen.has('title')) continue;
    if (!best || seen.size > best.matched) best = { headerRow: i, columns, matched: seen.size };
  }
  return best;
}

// ---------------------------------------------------------------- 解析結果

export interface ParsedRecord {
  /** 元ファイルでの行番号（1始まり、見出し行を含めて数える） */
  line: number;
  values: Record<string, string>;
}

export interface ParsedTable {
  kind: ImportKind;
  sheetName: string;
  /** 対応づけできた見出し（元の表記 → 項目名） */
  recognized: { header: string; label: string }[];
  /** 対応づけできなかった見出し（取り込まれない） */
  ignored: string[];
  records: ParsedRecord[];
  /** タイトルが空で飛ばす行の行番号 */
  noTitleLines: number[];
  /** 反対側（蔵書 ⇔ 読書記録）のファイルらしい場合の注意 */
  looksLikeOther: boolean;
}

/** 表から見出し行を探し、各行を {項目キー: 文字列} に変換する */
export function parseTable(sheets: RawSheet[], kind: ImportKind): ParsedTable {
  let chosen: { sheet: RawSheet; header: HeaderMatch } | null = null;
  for (const sheet of sheets) {
    const header = findHeader(sheet.rows, kind);
    if (header && (!chosen || header.matched > chosen.header.matched)) chosen = { sheet, header };
  }
  if (!chosen) {
    throw new ImportFileError(
      '見出し行が見つかりませんでした。1行目（またはタイトル行の下）に「タイトル」という見出しの列がある表を選んでください。',
    );
  }
  const { sheet, header } = chosen;
  const headerCells = sheet.rows[header.headerRow] ?? [];
  const recognized: ParsedTable['recognized'] = [];
  const ignored: string[] = [];
  headerCells.forEach((c, i) => {
    const h = cellText(c);
    if (!h) return;
    const spec = header.columns[i];
    if (spec) recognized.push({ header: h, label: spec.label });
    else ignored.push(h);
  });

  const records: ParsedRecord[] = [];
  const noTitleLines: number[] = [];
  for (let r = header.headerRow + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    const values: Record<string, string> = {};
    let any = false;
    header.columns.forEach((spec, i) => {
      if (!spec) return;
      const t = cellText(row[i]);
      if (t) {
        values[spec.key] = t;
        any = true;
      }
    });
    if (!any) continue;
    if (!values.title) {
      noTitleLines.push(r + 1);
      continue;
    }
    records.push({ line: r + 1, values });
  }

  // 反対側の項目でより多く一致するなら注意を出す（例：読書記録のファイルを蔵書に取り込もうとしている）
  const other = findHeader(sheet.rows, kind === 'items' ? 'reading' : 'items');
  const distinctive = kind === 'items' ? ['収蔵館', '借りた日', '返却期限', '状況'] : ['配架場所', '入手区分', '所蔵ステータス', '支払額'];
  const headerSet = new Set(headerCells.map((c) => normHeader(cellText(c))));
  const looksLikeOther = !!other && distinctive.some((d) => [...headerSet].some((h) => h.startsWith(normHeader(d))));

  return { kind, sheetName: sheet.name, recognized, ignored, records, noTitleLines, looksLikeOther };
}

// ---------------------------------------------------------------- 値の変換

function codeFrom<T extends string>(labels: Record<T, string>, v: string | undefined): T | undefined {
  if (!v) return undefined;
  const t = v.normalize('NFKC').trim();
  if (t in labels) return t as T;
  const lower = t.toLowerCase();
  for (const [code, label] of Object.entries(labels) as [T, string][]) {
    if (code.toLowerCase() === lower || label === t) return code;
  }
  // 「一般書」「雑誌」「読了」のような部分一致
  for (const [code, label] of Object.entries(labels) as [T, string][]) {
    if (label.split(/[・、]/).some((part) => part && (t.includes(part) || (t.length >= 2 && part.includes(t))))) return code;
  }
  return undefined;
}

/** 区切り文字（/ 、 , ; 改行）で分割。区切りが無ければ空白で分割（このアプリの旧CSVのタグ形式） */
function splitList(v: string | undefined, allowSpace: boolean): string[] {
  if (!v) return [];
  const t = v.trim();
  const parts = /[/／、,，;；\n]/.test(t) ? t.split(/\s*[/／、,，;；\n]\s*/) : allowSpace ? t.split(/[\s　]+/) : [t];
  return [...new Set(parts.map((s) => s.trim()).filter(Boolean))];
}

/** 「山田太郎（編）」「山田太郎(編)」→ {name, role} */
function parseAuthors(v: string | undefined): ItemAuthor[] {
  return splitList(v, false).map((s) => {
    const m = s.match(/^(.+?)\s*[（(]([^）)]{1,6})[）)]$/);
    return m ? { name: m[1].trim(), name_kana: null, role: m[2].trim() } : { name: s, name_kana: null, role: '著' };
  });
}

function parseNumber(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.normalize('NFKC').replace(/[¥￥$€£,\s円]|JPY|USD|EUR|GBP/gi, ''));
  return Number.isFinite(n) ? n : null;
}

function parseCurrency(price: string | undefined): string | null {
  if (!price) return null;
  const m = price.toUpperCase().match(/\b(USD|EUR|GBP|CNY|KRW|TWD)\b/);
  if (m) return m[1];
  if (/\$/.test(price)) return 'USD';
  if (/€/.test(price)) return 'EUR';
  if (/£/.test(price)) return 'GBP';
  return null;
}

function parseRating(v: string | undefined): number | null {
  if (!v) return null;
  const stars = (v.match(/[★⭐]/g) ?? []).length;
  const n = stars || Math.round(Number(v.normalize('NFKC')));
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

function dateValue(v: string | undefined): string | null {
  if (!v) return null;
  // Excel が日付を通し番号（例 45678）のまま渡してきた場合
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const n = Number(v);
    if (n > 20000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000);
      return cellText(d);
    }
  }
  return normalizeDateInput(v);
}

function isbnValue(v: string): string {
  return normalizeIsbn(v) ?? digitsOnly(v);
}

/** 「110巻 2号」「Vol.3 No.2」→ [巻, 号]。分けられなければ全体を巻として扱う */
function splitVolumeIssue(v: string): [string | null, string | null] {
  const t = v.normalize('NFKC').trim();
  let m = t.match(/^(.*?)\s*巻\s*(.*?)\s*号?$/);
  if (m && m[1]) return [m[1], m[2] || null];
  m = t.match(/^vol\.?\s*(\S+)\s*,?\s*(?:no\.?\s*(\S+))?$/i);
  if (m) return [m[1], m[2] ?? null];
  m = t.match(/^(.*?)\s*号$/);
  if (m) return [null, m[1]];
  return [t, null];
}

function parseCustomField(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const o = JSON.parse(v);
    if (o && typeof o === 'object' && !Array.isArray(o)) return Object.keys(o).length ? JSON.stringify(o) : null;
  } catch {
    // 「キー: 値 / キー2: 値2」形式（共有画面のExcel）
  }
  const o: Record<string, string> = {};
  for (const part of v.split(/\s*\/\s*/)) {
    const m = part.match(/^(.+?)\s*[:：]\s*(.*)$/);
    if (m) o[m[1].trim()] = m[2].trim();
  }
  return Object.keys(o).length ? JSON.stringify(o) : null;
}

// ---------------------------------------------------------------- 行 → 下書き

/** ファイルの値を蔵書の下書きに上書きする（空欄の項目は元の値を残す） */
function applyItemValues(d: ItemDraft, v: Record<string, string>): ItemDraft {
  const out: ItemDraft = { ...d, identifiers: [...d.identifiers], authors: [...d.authors], tags: [...d.tags] };
  const set = <K extends keyof ItemDraft>(k: K, val: ItemDraft[K] | undefined | '') => {
    if (val !== undefined && val !== '' && val !== null) out[k] = val;
  };
  set('material_type', codeFrom(MATERIAL_TYPES, v.material_type));
  set('title', v.title);
  set('subtitle', v.subtitle);
  set('title_kana', v.title_kana);
  if (v.authors) out.authors = parseAuthors(v.authors);
  set('publisher', v.publisher);
  set('published_date', v.published_date ? dateValue(v.published_date) : undefined);
  set('edition', v.edition);
  set('extent', v.extent);
  set('language', v.language);
  set('series_title', v.series_title);
  if (v.volume_issue && !v.volume && !v.issue) {
    const [vol, iss] = splitVolumeIssue(v.volume_issue);
    set('volume', vol ?? undefined);
    set('issue', iss ?? undefined);
  }
  set('volume', v.volume);
  set('issue', v.issue);
  set('event_info', v.event_info);

  const ids: Identifier[] = [];
  for (const s of splitList(v.isbn, true)) ids.push({ id_type: 'ISBN', id_value: isbnValue(s) });
  for (const s of splitList(v.issn, true)) ids.push({ id_type: 'ISSN', id_value: s.normalize('NFKC').toUpperCase() });
  for (const s of splitList(v.ncid, true)) ids.push({ id_type: 'NCID', id_value: s.normalize('NFKC').toUpperCase() });
  for (const s of splitList(v.ndl, true)) ids.push({ id_type: 'NDL', id_value: s });
  for (const s of splitList(v.doi, true)) ids.push({ id_type: 'DOI', id_value: s });
  for (const s of splitList(v.jan, true)) ids.push({ id_type: 'JAN', id_value: digitsOnly(s) });
  for (const s of splitList(v.other_ids, true)) {
    const m = s.match(/^([A-Za-z]+):(.+)$/);
    ids.push(m ? { id_type: m[1].toUpperCase(), id_value: m[2] } : { id_type: 'OTHER', id_value: s });
  }
  if (ids.length) {
    // ファイルに書かれた種類の識別子だけを置き換える
    const types = new Set(ids.map((i) => i.id_type));
    out.identifiers = [...out.identifiers.filter((i) => !types.has(i.id_type)), ...ids].filter(
      (x, i, arr) => x.id_value && arr.findIndex((y) => y.id_type === x.id_type && y.id_value === x.id_value) === i,
    );
  }

  set('acquisition_type', codeFrom(ACQUISITION_TYPES, v.acquisition_type));
  set('acquired_date', v.acquired_date ? dateValue(v.acquired_date) : undefined);
  set('acquired_from', v.acquired_from);
  if (v.price) {
    set('price', parseNumber(v.price));
    set('currency', parseCurrency(v.price));
  }
  set('currency', v.currency?.toUpperCase());
  set('list_price', parseNumber(v.list_price));
  set('status', codeFrom(STATUSES, v.status));
  set('location', v.location);
  set('lent_to', v.lent_to);
  set('ndc', v.ndc);
  if (v.tags) out.tags = splitList(v.tags, true);
  set('notes', v.notes);
  set('review', v.review);
  set('cover_url', v.cover_url && /^https?:\/\//.test(v.cover_url) ? v.cover_url : undefined);
  set('custom_json', parseCustomField(v.custom) ?? undefined);
  return out;
}

function applyLogValues(d: ReadingLogDraft, v: Record<string, string>): ReadingLogDraft {
  const out: ReadingLogDraft = { ...d, tags: [...d.tags] };
  const set = <K extends keyof ReadingLogDraft>(k: K, val: ReadingLogDraft[K] | undefined | '') => {
    if (val !== undefined && val !== '' && val !== null) out[k] = val;
  };
  set('title', v.title);
  set('subtitle', v.subtitle);
  set('title_kana', v.title_kana);
  set('authors', v.authors);
  set('publisher', v.publisher);
  set('published_date', v.published_date ? dateValue(v.published_date) : undefined);
  set('material_type', codeFrom(MATERIAL_TYPES, v.material_type));
  set('series_title', v.series_title);
  if (v.volume_issue && !v.volume && !v.issue) {
    const [vol, iss] = splitVolumeIssue(v.volume_issue);
    set('volume', vol ?? undefined);
    set('issue', iss ?? undefined);
  }
  set('volume', v.volume);
  set('issue', v.issue);
  set('isbn', v.isbn ? isbnValue(splitList(v.isbn, true)[0] ?? v.isbn) : undefined);
  set('issn', v.issn?.normalize('NFKC').toUpperCase());
  set('ncid', v.ncid?.normalize('NFKC').toUpperCase());
  set('ndl_id', v.ndl_id);
  set('other_id', v.other_id);
  set('reading_status', codeFrom(READING_STATUSES, v.reading_status));
  set('library_name', v.library_name);
  set('call_number', v.call_number);
  set('borrowed_date', v.borrowed_date ? dateValue(v.borrowed_date) : undefined);
  set('due_date', v.due_date ? dateValue(v.due_date) : undefined);
  set('returned_date', v.returned_date ? dateValue(v.returned_date) : undefined);
  set('rating', parseRating(v.rating));
  if (v.tags) out.tags = splitList(v.tags, true);
  set('review', v.review);
  set('cover_url', v.cover_url && /^https?:\/\//.test(v.cover_url) ? v.cover_url : undefined);
  return out;
}

// ---------------------------------------------------------------- 既存データとの照合

/** 同じ資料かどうかを判断する鍵（ID・ISBN・タイトル＋巻号） */
function titleKey(title: string, volume?: string | null, issue?: string | null): string {
  const n = (s: string | null | undefined) => (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  return `${n(title)}|${n(volume)}|${n(issue)}`;
}

interface ExistingIndex {
  ids: Set<string>;
  byIsbn: Map<string, string>;
  byTitle: Map<string, string>;
}

async function loadItemIndex(): Promise<ExistingIndex> {
  const [rows, isbns] = await Promise.all([
    query<{ id: string; title: string; volume: string | null; issue: string | null }>('SELECT id, title, volume, issue FROM items'),
    query<{ item_id: string; id_value: string }>("SELECT item_id, id_value FROM identifiers WHERE id_type = 'ISBN'"),
  ]);
  const idx: ExistingIndex = { ids: new Set(), byIsbn: new Map(), byTitle: new Map() };
  for (const r of rows) {
    idx.ids.add(r.id);
    idx.byTitle.set(titleKey(r.title, r.volume, r.issue), r.id);
  }
  for (const r of isbns) idx.byIsbn.set(r.id_value, r.item_id);
  return idx;
}

async function loadLogIndex(): Promise<ExistingIndex> {
  const rows = await query<{ id: string; title: string; isbn: string | null; borrowed_date: string | null }>(
    'SELECT id, title, isbn, borrowed_date FROM reading_logs',
  );
  const idx: ExistingIndex = { ids: new Set(), byIsbn: new Map(), byTitle: new Map() };
  for (const r of rows) {
    idx.ids.add(r.id);
    // 読書記録は同じ本を何度も借りることがあるので「本＋借りた日」で同一とみなす
    if (r.isbn) idx.byIsbn.set(`${r.isbn}|${r.borrowed_date ?? ''}`, r.id);
    idx.byTitle.set(`${titleKey(r.title)}|${r.borrowed_date ?? ''}`, r.id);
  }
  return idx;
}

function matchItem(idx: ExistingIndex, d: ItemDraft, fileId?: string): string | null {
  if (fileId && idx.ids.has(fileId)) return fileId;
  for (const i of d.identifiers) if (i.id_type === 'ISBN' && idx.byIsbn.has(i.id_value)) return idx.byIsbn.get(i.id_value)!;
  return idx.byTitle.get(titleKey(d.title, d.volume, d.issue)) ?? null;
}

function matchLog(idx: ExistingIndex, d: ReadingLogDraft, fileId?: string): string | null {
  if (fileId && idx.ids.has(fileId)) return fileId;
  if (d.isbn) {
    const hit = idx.byIsbn.get(`${d.isbn}|${d.borrowed_date ?? ''}`);
    if (hit) return hit;
  }
  return idx.byTitle.get(`${titleKey(d.title)}|${d.borrowed_date ?? ''}`) ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------- 取り込み計画と実行

/** skip：同じ資料は飛ばす ／ update：同じ資料は上書き更新 ／ add：すべて新しく追加 */
export type DuplicateMode = 'skip' | 'update' | 'add';

export interface ImportPlan {
  kind: ImportKind;
  total: number;
  /** 既存データと同じとみなした行の数 */
  duplicates: number;
  /** 先頭数件のプレビュー */
  preview: { line: number; title: string; sub: string; duplicate: boolean }[];
}

/** 取り込み前の確認用：重複件数とプレビューを計算する（書き込みはしない） */
export async function planImport(t: ParsedTable): Promise<ImportPlan> {
  const idx = t.kind === 'items' ? await loadItemIndex() : await loadLogIndex();
  let duplicates = 0;
  const preview: ImportPlan['preview'] = [];
  for (const rec of t.records) {
    let dup: boolean;
    let sub: string;
    if (t.kind === 'items') {
      const d = applyItemValues(emptyDraft(), rec.values);
      dup = !!matchItem(idx, d, rec.values.id);
      sub = [d.authors.map((a) => a.name).join('、'), d.publisher, d.published_date].filter(Boolean).join(' ／ ');
    } else {
      const d = applyLogValues(emptyLogDraft(), rec.values);
      dup = !!matchLog(idx, d, rec.values.id);
      sub = [d.authors, d.library_name, d.borrowed_date].filter(Boolean).join(' ／ ');
    }
    if (dup) duplicates++;
    if (preview.length < 8) preview.push({ line: rec.line, title: rec.values.title, sub, duplicate: dup });
  }
  return { kind: t.kind, total: t.records.length, duplicates, preview };
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
}

export async function runImport(
  t: ParsedTable,
  mode: DuplicateMode,
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const result: ImportResult = { added: 0, updated: 0, skipped: 0 };
  const stmts: Stmt[] = [];
  const usedIds = new Set<string>();

  if (t.kind === 'items') {
    const idx = await loadItemIndex();
    for (let i = 0; i < t.records.length; i++) {
      const v = t.records[i].values;
      const fresh = applyItemValues(emptyDraft(), v);
      if (!v.language) fresh.language = guessLanguage(fresh.title) ?? 'ja';
      const hit = mode === 'add' ? null : matchItem(idx, fresh, v.id);
      if (hit && mode === 'skip') {
        result.skipped++;
      } else if (hit && mode === 'update') {
        const cur = await getItem(hit);
        if (cur) {
          const merged = applyItemValues(draftFromItem(cur), v);
          stmts.push(...(await buildItemSave(merged, { writeReview: true, cleanup: false })).stmts);
          result.updated++;
        }
      } else {
        // ファイルのIDが未使用なら引き継ぐ（別の端末とのやり取りで再取り込みしても重複しないように）
        const keepId = v.id && UUID_RE.test(v.id) && !idx.ids.has(v.id) && !usedIds.has(v.id) ? v.id : undefined;
        const { id, stmts: s } = await buildItemSave({ ...fresh, id: keepId }, { forceInsert: true, cleanup: false });
        usedIds.add(id);
        stmts.push(...s);
        result.added++;
      }
      onProgress?.(i + 1, t.records.length);
    }
    stmts.push(...orphanCleanup());
  } else {
    const idx = await loadLogIndex();
    for (let i = 0; i < t.records.length; i++) {
      const v = t.records[i].values;
      const base = emptyLogDraft();
      // 取り込みでは「今日」を勝手に入れない。状況が無ければ、返却日があれば読了・無ければ借用中
      base.borrowed_date = null;
      const fresh = applyLogValues(base, v);
      if (!v.reading_status) fresh.reading_status = fresh.returned_date ? 'finished' : 'borrowing';
      const hit = mode === 'add' ? null : matchLog(idx, fresh, v.id);
      if (hit && mode === 'skip') {
        result.skipped++;
      } else if (hit && mode === 'update') {
        const cur = await getReadingLog(hit);
        if (cur) {
          stmts.push(...(await buildReadingLogSave(applyLogValues(draftFromLog(cur), v))).stmts);
          result.updated++;
        }
      } else {
        const keepId = v.id && UUID_RE.test(v.id) && !idx.ids.has(v.id) && !usedIds.has(v.id) ? v.id : undefined;
        const { id, stmts: s } = await buildReadingLogSave({ ...fresh, id: keepId }, { forceInsert: true });
        usedIds.add(id);
        stmts.push(...s);
        result.added++;
      }
      onProgress?.(i + 1, t.records.length);
    }
  }
  // 全件を1回のトランザクションで書き込む（途中で失敗したら何も変わらない）
  if (stmts.length) await batch(stmts);
  return result;
}
