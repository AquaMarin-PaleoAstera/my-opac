/** 書誌データ取得アダプタ層の共通型 */
import type { Identifier, ItemAuthor, MaterialType } from '../types';

export type BibQueryKind = 'isbn' | 'issn' | 'ncid' | 'keyword';

export interface BibQuery {
  kind: BibQueryKind;
  value: string;
  /** 詳細検索（kind === 'keyword' のときのみ）。value と併用可 */
  title?: string;
  author?: string;
  publisher?: string;
}

/** 詳細検索の各項目を空白区切りでまとめた表示用文字列 */
export function describeQuery(q: BibQuery): string {
  return [q.value, q.title && `書名:${q.title}`, q.author && `著者:${q.author}`, q.publisher && `出版者:${q.publisher}`].filter(Boolean).join(' ');
}

/** 外部ソースから得られた候補（フォームへ流し込める形） */
export interface BibCandidate {
  source: string; // 'openBD' | 'Google Books' | ...
  sourceId?: string;
  material_type?: MaterialType;
  title: string;
  subtitle?: string | null;
  title_kana?: string | null;
  publisher?: string | null;
  published_date?: string | null;
  edition?: string | null;
  extent?: string | null;
  language?: string | null;
  series_title?: string | null;
  volume?: string | null;
  issue?: string | null;
  list_price?: number | null;
  ndc?: string | null;
  cover_url?: string | null;
  authors: ItemAuthor[];
  identifiers: Identifier[];
  description?: string | null;
}

export interface BibSourceContext {
  googleBooksApiKey?: string;
  proxyUrl?: string;
  ciniiAppId?: string;
  signal?: AbortSignal;
}

/** 書誌ソースのアダプタ。新しいAPIはこのインターフェースを実装して登録するだけで追加できる */
export interface BibSource {
  id: string;
  name: string;
  /** ISBN検索で、他ソースが見つからなかったときだけ問い合わせる（低速・混雑しやすいAPI向け） */
  isbnFallback?: boolean;
  /** 1回の問い合わせの制限時間（ミリ秒） */
  timeoutMs?: number;
  /** このクエリ種別を扱えるか（設定値も考慮） */
  supports(kind: BibQueryKind, ctx: BibSourceContext): boolean;
  search(q: BibQuery, ctx: BibSourceContext): Promise<BibCandidate[]>;
}

/** 'YYYYMMDD' / 'YYYYMM' / 'YYYY-MM-DD' 等を 'YYYY[-MM[-DD]]' に整形 */
export function normalizeDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.normalize('NFKC').trim();
  let m = t.match(/^(\d{4})[-/.]?(\d{1,2})?[-/.]?(\d{1,2})?/);
  if (!m) {
    m = t.match(/(\d{4})/);
    return m ? m[1] : null;
  }
  const [, y, mo, d] = m;
  if (!mo) return y;
  const mm = mo.padStart(2, '0');
  if (!d) return `${y}-${mm}`;
  return `${y}-${mm}-${d.padStart(2, '0')}`;
}

/** HTTPエラーを利用者向けの短い文に変換 */
export class HttpError extends Error {
  constructor(public status: number) {
    super(
      status === 429
        ? '混雑のため一時的に利用制限中です（時間をおいて再試行してください）'
        : status >= 500
          ? `サーバーエラー（HTTP ${status}）`
          : `取得に失敗しました（HTTP ${status}）`,
    );
    this.name = 'HttpError';
  }
}

async function fetchOk(url: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'AbortError' || name === 'TimeoutError') throw e;
    throw new Error('接続できませんでした（オフライン、または相手側の障害）');
  }
  if (!res.ok) throw new HttpError(res.status);
  return res;
}

export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return (await (await fetchOk(url, signal)).json()) as T;
}

export async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  return (await fetchOk(url, signal)).text();
}

/**
 * 利用者による中断（signal）と制限時間の両方で止まる AbortSignal を作る。
 * 制限時間切れは name === 'TimeoutError' で区別できる。
 */
export function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  const ac = new AbortController();
  const fwd = (s: AbortSignal) => () => ac.abort(s.reason);
  signal.addEventListener('abort', fwd(signal), { once: true });
  timeout.addEventListener('abort', fwd(timeout), { once: true });
  return ac.signal;
}

/** 重複候補を除く（同じISBN、またはISBNがなければ同じ書名・出版者・年・巻は最初の1件だけ残す） */
export function dedupeCandidates(list: BibCandidate[]): BibCandidate[] {
  const seen = new Set<string>();
  const out: BibCandidate[] = [];
  for (const c of list) {
    const isbn = c.identifiers.find((i) => i.id_type === 'ISBN')?.id_value;
    const key = isbn
      ? `isbn:${isbn}`
      : `t:${c.title.normalize('NFKC').replace(/\s+/g, '').toLowerCase()}|${(c.publisher ?? '').normalize('NFKC').replace(/\s+/g, '')}|${(c.published_date ?? '').slice(0, 4)}|${c.volume ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}
