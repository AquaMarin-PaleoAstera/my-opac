/**
 * 国立国会図書館サーチ（NDLサーチ）OpenSearch アダプタ
 * https://ndlsearch.ndl.go.jp/help/api/specifications
 * APIキー不要・CORS対応。和書のキーワード・著者検索に強い。
 * 応答が遅く同時アクセス数の制限もあるため、ISBN検索では他ソースで見つからないときだけ使う。
 */
import type { Identifier, ItemAuthor, MaterialType } from '../types';
import { normalizeIsbn } from '../lib/isbn';
import { cleanPersonName } from './openbd';
import { fetchText, HttpError, normalizeDate, type BibCandidate, type BibSource } from './types';

const ENDPOINT = 'https://ndlsearch.ndl.go.jp/api/opensearch';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });
}

const LANG: Record<string, string> = { jpn: 'ja', eng: 'en', ger: 'de', fre: 'fr', chi: 'zh', kor: 'ko' };

const texts = (el: Element, tag: string) => Array.from(el.getElementsByTagName(tag), (n) => n.textContent?.trim() ?? '').filter(Boolean);
const text = (el: Element, tag: string) => texts(el, tag)[0] ?? null;
const typed = (el: Element, tag: string, type: RegExp) =>
  Array.from(el.getElementsByTagName(tag))
    .filter((n) => type.test(n.getAttribute('xsi:type') ?? ''))
    .map((n) => n.textContent?.trim() ?? '')
    .filter(Boolean);

/** カタカナ・記号だけの名前（読みしか入っていない典拠）か */
const isKanaOnly = (s: string) => /^[゠-ヿ\s,，・ー]+$/.test(s);

/** description 内の「責任表示：夏目漱石 著,近藤いね子 訳」を取り出す */
function responsibility(el: Element): ItemAuthor[] {
  const html = text(el, 'description') ?? '';
  const m = html.match(/責任表示：([^<]+)/);
  if (!m) return [];
  return m[1]
    .split(/\s*[,，]\s*/)
    .map((part) => {
      const r = part.trim().match(/^(.+?)\s*(著|編著|編|訳|監修|監訳|絵|写真|作|文|執筆|原作|解説|校注|校訂|編集)?$/);
      return r ? { name: r[1].replace(/\s*\[?ほか\]?$/, '').trim(), role: r[2] ?? '著' } : null;
    })
    .filter((a): a is ItemAuthor => !!a && !!a.name);
}

function authorsOf(el: Element): ItemAuthor[] {
  const creators = texts(el, 'dc:creator');
  const kana = texts(el, 'dcndl:creatorTranscription');
  if (creators.length && !creators.every(isKanaOnly)) {
    return creators.map((c, i) => {
      // NDL典拠形「夏目, 漱石, 1867-1916」→「夏目漱石」、末尾の役割語も分離
      const r = c.match(/^(.+?)\s+(著|編著|編|訳|監修|監訳|絵|写真|作|文|執筆|原作|解説|編集)$/);
      return {
        name: cleanPersonName(r ? r[1] : c),
        name_kana: kana[i] ? cleanPersonName(kana[i], true) : null,
        role: r?.[2] ?? '著',
      };
    });
  }
  const resp = responsibility(el);
  if (resp.length) return resp.map((a, i) => ({ ...a, name_kana: kana[i] ? cleanPersonName(kana[i], true) : null }));
  return creators.map((c) => ({ name: cleanPersonName(c, true), role: '著' }));
}

function materialOf(el: Element): MaterialType {
  const cats = texts(el, 'category');
  if (cats.some((c) => /雑誌|新聞/.test(c))) return 'journal';
  return 'book';
}

function itemToCandidate(el: Element): BibCandidate {
  const setTitle = text(el, 'dc:title') ?? text(el, 'title') ?? '（無題）';
  const volumeTitle = text(el, 'dcndl:volumeTitle');
  const isbn = typed(el, 'dc:identifier', /ISBN/i).map((v) => normalizeIsbn(v)).find(Boolean) ?? null;
  const issn = typed(el, 'dc:identifier', /ISSN$/i)[0];
  const identifiers: Identifier[] = [];
  if (isbn) identifiers.push({ id_type: 'ISBN', id_value: isbn });
  if (issn) identifiers.push({ id_type: 'ISSN', id_value: issn });
  const ndc = typed(el, 'dc:subject', /NDC10/)[0] ?? typed(el, 'dc:subject', /NDC9/)[0] ?? typed(el, 'dc:subject', /NDC/)[0] ?? null;
  const priceRaw = text(el, 'dcndl:price');
  const price = priceRaw ? Number(priceRaw.normalize('NFKC').replace(/[^\d.]/g, '')) : NaN;
  const langCode = typed(el, 'dc:language', /ISO639/)[0];

  return {
    source: 'NDLサーチ',
    sourceId: text(el, 'link') ?? undefined,
    material_type: materialOf(el),
    // 「全集名 7 こころ」のような巻冊は、各巻タイトルを書名・全集名をシリーズに
    title: volumeTitle ?? setTitle,
    title_kana: (volumeTitle ? text(el, 'dcndl:volumeTitleTranscription') : text(el, 'dcndl:titleTranscription')) ?? null,
    series_title: volumeTitle ? setTitle : text(el, 'dcndl:seriesTitle'),
    volume: text(el, 'dcndl:volume'),
    publisher: text(el, 'dc:publisher'),
    published_date: normalizeDate(text(el, 'dcterms:issued') ?? text(el, 'dc:date')),
    edition: text(el, 'dcndl:edition'),
    extent: text(el, 'dc:extent'),
    language: langCode ? LANG[langCode] ?? langCode : null,
    list_price: Number.isFinite(price) && price > 0 ? price : null,
    ndc,
    cover_url: null,
    authors: authorsOf(el),
    identifiers,
  };
}

export function parseNdlRss(xml: string): BibCandidate[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('応答を読み取れませんでした');
  return Array.from(doc.getElementsByTagName('item'), itemToCandidate);
}

export const ndlSource: BibSource = {
  id: 'ndl',
  name: 'NDLサーチ',
  isbnFallback: true,
  timeoutMs: 25000,
  supports: (kind) => kind === 'isbn' || kind === 'keyword' || kind === 'issn',
  async search(q, ctx) {
    const params = new URLSearchParams({ cnt: q.kind === 'keyword' ? '30' : '5' });
    if (q.kind === 'isbn') params.set('isbn', q.value);
    else if (q.kind === 'issn') params.set('issn', q.value);
    else {
      params.set('mediatype', 'books');
      if (q.value) params.set('any', q.value);
      if (q.title) params.set('title', q.title);
      if (q.author) params.set('creator', q.author);
      if (q.publisher) params.set('publisher', q.publisher);
    }
    const url = `${ENDPOINT}?${params}`;
    // 同時アクセス数の上限で 429 が返ることがよくあるので、少し待って2回まで再試行する
    for (let attempt = 0; ; attempt++) {
      try {
        return parseNdlRss(await fetchText(url, ctx.signal));
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 429) || attempt >= 2) throw e;
        await sleep(1500 * (attempt + 1), ctx.signal);
      }
    }
  },
};
