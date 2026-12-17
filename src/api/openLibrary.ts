/**
 * Open Library アダプタ（https://openlibrary.org/developers/api）
 * APIキー不要・CORS対応。洋書のISBN検索とキーワード検索に強い。
 */
import type { Identifier } from '../types';
import { normalizeIsbn } from '../lib/isbn';
import { fetchJson, normalizeDate, type BibCandidate, type BibSource } from './types';

const LANG: Record<string, string> = {
  eng: 'en', jpn: 'ja', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr', chi: 'zh', zho: 'zh',
  kor: 'ko', spa: 'es', ita: 'it', rus: 'ru', por: 'pt', dut: 'nl', nld: 'nl', lat: 'la',
};
const lang = (codes?: string[]) => (codes?.[0] ? LANG[codes[0]] ?? codes[0] : null);

/**
 * Open Library には UTF-8 を Latin-1 として二重に符号化した文字化け（"ToÌ„kyoÌ„"）が混ざることがある。
 * 化けの典型パターンがあり、復号して正しい UTF-8 になるときだけ直す。
 */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

function fixMojibake(s: string | undefined): string | null {
  if (!s) return s ?? null;
  if (!/[ÂÃÄÅÆÇÌÍÎÏ][\u0080-ÿŒ-™]/.test(s)) return s;
  const bytes: number[] = [];
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    const i = CP1252.indexOf(ch);
    if (code <= 0xff) bytes.push(code);
    else if (i >= 0) bytes.push(0x80 + i);
    else return s; // Latin-1/CP1252 外の文字がある＝化けではない
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)).normalize('NFC');
  } catch {
    return s;
  }
}

const cover = (id?: number) => (id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);

function isbnIds(list: (string | undefined)[]): Identifier[] {
  for (const raw of list) {
    const n = raw ? normalizeIsbn(raw) : null;
    if (n) return [{ id_type: 'ISBN', id_value: n }];
  }
  return [];
}

// ---------------------------------------------------------------- ISBN

interface OlBook {
  title?: string;
  subtitle?: string;
  authors?: { name: string }[];
  publishers?: { name: string }[];
  publish_date?: string;
  number_of_pages?: number;
  pagination?: string;
  cover?: { small?: string; medium?: string; large?: string };
  identifiers?: { isbn_13?: string[]; isbn_10?: string[] };
  classifications?: { dewey_decimal_class?: string[] };
  key?: string;
}

function bookToCandidate(b: OlBook, isbn: string): BibCandidate {
  return {
    source: 'Open Library',
    sourceId: b.key,
    material_type: 'book',
    title: fixMojibake(b.title) ?? '（無題）',
    subtitle: fixMojibake(b.subtitle),
    publisher: fixMojibake(b.publishers?.map((p) => p.name).join(', ')) || null,
    published_date: normalizeDate(b.publish_date),
    extent: b.number_of_pages ? `${b.number_of_pages}p` : b.pagination ?? null,
    cover_url: b.cover?.medium ?? b.cover?.large ?? b.cover?.small ?? null,
    authors: (b.authors ?? []).map((a) => ({ name: fixMojibake(a.name) ?? a.name, role: '著' })),
    identifiers: [{ id_type: 'ISBN', id_value: isbn }],
  };
}

// ---------------------------------------------------------------- キーワード

interface OlEdition {
  key?: string;
  title?: string;
  subtitle?: string;
  isbn?: string[];
  publisher?: string[];
  publish_date?: string[];
  cover_i?: number;
  language?: string[];
}
interface OlWork {
  key: string;
  title?: string;
  subtitle?: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  language?: string[];
  editions?: { docs?: OlEdition[] };
}

/** 作品（work）単位の結果から、検索語に最も合う版（edition）を書誌として使う */
function workToCandidate(w: OlWork): BibCandidate {
  const e = w.editions?.docs?.[0] ?? {};
  return {
    source: 'Open Library',
    sourceId: e.key ?? w.key,
    material_type: 'book',
    title: fixMojibake(e.title ?? w.title) ?? '（無題）',
    subtitle: fixMojibake(e.subtitle ?? w.subtitle),
    publisher: fixMojibake(e.publisher?.[0]),
    published_date: normalizeDate(e.publish_date?.[0]) ?? (w.first_publish_year ? String(w.first_publish_year) : null),
    language: lang(e.language ?? w.language),
    cover_url: cover(e.cover_i ?? w.cover_i),
    authors: (w.author_name ?? []).map((name) => ({ name: fixMojibake(name) ?? name, role: '著' })),
    identifiers: isbnIds((e.isbn ?? []).sort((a, b) => b.length - a.length)),
  };
}

const SEARCH_FIELDS = [
  'key', 'title', 'subtitle', 'author_name', 'cover_i', 'first_publish_year', 'language',
  'editions', 'editions.key', 'editions.title', 'editions.subtitle', 'editions.isbn',
  'editions.publisher', 'editions.publish_date', 'editions.cover_i', 'editions.language',
].join(',');

export const openLibrarySource: BibSource = {
  id: 'open-library',
  name: 'Open Library',
  timeoutMs: 15000,
  supports: (kind) => kind === 'isbn' || kind === 'keyword',
  async search(q, ctx) {
    if (q.kind === 'isbn') {
      const key = `ISBN:${q.value}`;
      const data = await fetchJson<Record<string, OlBook>>(
        `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`,
        ctx.signal,
      );
      const b = data[key];
      return b ? [bookToCandidate(b, q.value)] : [];
    }
    const params = new URLSearchParams({ limit: '20', fields: SEARCH_FIELDS });
    // q は3文字以上が必須（「恐竜」など短い和文は 422 になる）ので、短い語は書名検索として送る
    if (q.value && [...q.value].length >= 3) params.set('q', q.value);
    else if (q.value && !q.title) params.set('title', q.value);
    if (q.title) params.set('title', q.title);
    if (!params.has('q') && !params.has('title') && !q.author && !q.publisher) return [];
    if (q.author) params.set('author', q.author);
    if (q.publisher) params.set('publisher', q.publisher);
    const data = await fetchJson<{ docs?: OlWork[] }>(`https://openlibrary.org/search.json?${params}`, ctx.signal);
    return (data.docs ?? []).map(workToCandidate);
  },
};
