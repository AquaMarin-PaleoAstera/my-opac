/**
 * 書誌ソースのレジストリ。
 * 新しいAPIは BibSource を実装して BIB_SOURCES に足すだけで、ISBN検索・キーワード検索の両方に組み込まれる。
 */
import { digitsOnly, isValidIssn, looksLikeNcid, normalizeIsbn, formatIssn } from '../lib/isbn';
import { getSettings } from '../lib/settings';
import { googleBooksSource } from './googleBooks';
import { ndlSource } from './ndl';
import { openBdSource } from './openbd';
import { openLibrarySource } from './openLibrary';
import { dedupeCandidates, withTimeout, type BibCandidate, type BibQuery, type BibSource, type BibSourceContext } from './types';

/** ISBN検索ではこの順に優先して書誌を採用し、後ろのソースで欠けた項目・書影を補う */
export const BIB_SOURCES: BibSource[] = [openBdSource, googleBooksSource, openLibrarySource, ndlSource];

const DEFAULT_TIMEOUT = 12000;

export function contextFromSettings(signal?: AbortSignal): BibSourceContext {
  const s = getSettings();
  return { googleBooksApiKey: s.googleBooksApiKey, proxyUrl: s.proxyUrl, ciniiAppId: s.ciniiAppId, signal };
}

/** 入力文字列からクエリ種別を推定 */
export function detectQuery(input: string): BibQuery {
  const raw = input.normalize('NFKC').trim();
  const isbn = normalizeIsbn(raw);
  if (isbn) return { kind: 'isbn', value: isbn };
  if (/^\d{4}-?\d{3}[\dXx]$/.test(raw) && isValidIssn(raw)) return { kind: 'issn', value: formatIssn(digitsOnly(raw)) };
  if (looksLikeNcid(raw)) return { kind: 'ncid', value: raw.toUpperCase() };
  return { kind: 'keyword', value: raw };
}

export interface LookupResult {
  candidates: BibCandidate[];
  errors: string[];
  unsupported: boolean;
}

export interface LookupProgress {
  candidates: BibCandidate[];
  /** まだ応答待ちのソース名 */
  pending: string[];
}

const hasCjk = (s: string) => /[぀-ヿ㐀-鿿]/.test(s);

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/**
 * 検索語が書名・著者・出版者に含まれる候補を上に並べる（NDLサーチは並びが書名順で、
 * 本文中の語に当たっただけの資料も混ざるため）。同点はソースの並び順を保つ。
 */
function rankByRelevance(list: BibCandidate[], q: BibQuery): BibCandidate[] {
  const split = (s?: string) => (s ?? '').normalize('NFKC').split(/\s+/).map(norm).filter(Boolean);
  const any = split(q.value);
  const titleTerms = [...any, ...split(q.title)];
  const authorTerms = [...any, ...split(q.author)];
  const pubTerms = [...any, ...split(q.publisher)];
  const score = (c: BibCandidate) => {
    const title = norm([c.title, c.subtitle, c.series_title].join(' '));
    const authors = norm(c.authors.map((a) => `${a.name}${a.name_kana ?? ''}`).join(' '));
    const pub = norm(c.publisher);
    let s = 0;
    for (const t of titleTerms) if (title.includes(t)) s += 3;
    for (const t of authorTerms) if (authors.includes(t)) s += 2;
    for (const t of pubTerms) if (pub.includes(t)) s += 1;
    if (norm(c.title) === norm([q.value, q.title].filter(Boolean).join(''))) s += 2; // 書名の完全一致
    return s;
  };
  return list
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}

/** 1ソースを制限時間つきで実行。失敗は errors に積み、空配列を返す */
async function runOne(s: BibSource, q: BibQuery, ctx: BibSourceContext, errors: string[]): Promise<BibCandidate[]> {
  try {
    return await s.search(q, { ...ctx, signal: withTimeout(ctx.signal, s.timeoutMs ?? DEFAULT_TIMEOUT) });
  } catch (e) {
    if (ctx.signal?.aborted) return []; // 利用者が新しい検索を始めた
    const err = e as Error;
    const msg = err.name === 'TimeoutError' || err.name === 'AbortError' ? '応答がありませんでした（時間切れ）' : err.message;
    errors.push(`${s.name}: ${msg}`);
    return [];
  }
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** base の空欄を other の値で埋めた新しい候補を返す（base の値は上書きしない） */
export function fillMissing(base: BibCandidate, other: BibCandidate): BibCandidate {
  const merged = { ...base };
  let used = false;
  for (const k of Object.keys(other) as (keyof BibCandidate)[]) {
    if (isEmpty(merged[k]) && !isEmpty(other[k])) {
      (merged as Record<string, unknown>)[k] = other[k];
      used = true;
    }
  }
  if (used && !merged.source.includes(other.source)) merged.source = `${merged.source} + ${other.source}`;
  return merged;
}

/** ISBN検索：最初にヒットしたソースの書誌を土台に、他ソースの欠損項目・書影を補完 */
function mergeIsbn(results: BibCandidate[][]): BibCandidate | null {
  const [primary, ...rest] = results.filter((r) => r.length);
  if (!primary) return null;
  return rest.reduce((m, r) => fillMissing(m, r[0]), primary[0]);
}

/**
 * 対応ソースへ問い合わせる。
 * - ISBN：openBD / Google Books / Open Library を並行で検索し、どこにも無ければ NDLサーチ に問い合わせる。
 * - キーワード：全ソースを並行で検索し、届いた順に onProgress で途中結果を返す（NDLは応答が遅いため）。
 */
export async function lookup(
  q: BibQuery,
  signal?: AbortSignal,
  opts: { onProgress?: (p: LookupProgress) => void; noFallback?: boolean } = {},
): Promise<LookupResult> {
  const { onProgress } = opts;
  const ctx = contextFromSettings(signal);
  const sources = BIB_SOURCES.filter((s) => s.supports(q.kind, ctx));
  const errors: string[] = [];
  if (!sources.length) return { candidates: [], errors, unsupported: true };

  if (q.kind === 'isbn') {
    const first = sources.filter((s) => !s.isbnFallback);
    let results = await Promise.all(first.map((s) => runOne(s, q, ctx, errors)));
    if (!results.some((r) => r.length) && !signal?.aborted && !opts.noFallback) {
      const fallback = sources.filter((s) => s.isbnFallback);
      if (fallback.length) onProgress?.({ candidates: [], pending: fallback.map((s) => s.name) });
      results = await Promise.all(fallback.map((s) => runOne(s, q, ctx, errors)));
    }
    const merged = mergeIsbn(results);
    return { candidates: merged ? [merged] : [], errors, unsupported: false };
  }

  // 和文の検索語は NDLサーチ を先頭に、欧文は Google Books / Open Library を先頭に並べる
  const text = [q.value, q.title, q.author, q.publisher].join(' ');
  const ordered = hasCjk(text)
    ? [...sources.filter((s) => s.id === 'ndl'), ...sources.filter((s) => s.id !== 'ndl')]
    : sources;
  const results: (BibCandidate[] | null)[] = ordered.map(() => null);
  const collect = () => rankByRelevance(dedupeCandidates(results.flatMap((r) => r ?? [])), q);
  await Promise.all(
    ordered.map(async (s, i) => {
      results[i] = await runOne(s, q, ctx, errors);
      if (!signal?.aborted) onProgress?.({ candidates: collect(), pending: ordered.filter((_, j) => !results[j]).map((x) => x.name) });
    }),
  );
  return { candidates: collect(), errors, unsupported: false };
}
