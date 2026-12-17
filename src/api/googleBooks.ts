/** Google Books API アダプタ — ISBNのフォールバック、キーワード検索、洋書補完 */
import type { Identifier } from '../types';
import { normalizeIsbn } from '../lib/isbn';
import { fetchJson, HttpError, normalizeDate, type BibCandidate, type BibSource } from './types';

interface GbVolume {
  id: string;
  volumeInfo: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    publisher?: string;
    publishedDate?: string;
    description?: string;
    pageCount?: number;
    language?: string;
    industryIdentifiers?: { type: string; identifier: string }[];
    imageLinks?: { smallThumbnail?: string; thumbnail?: string };
    printType?: string;
  };
  saleInfo?: { listPrice?: { amount?: number; currencyCode?: string } };
}

function toCandidate(v: GbVolume): BibCandidate {
  const vi = v.volumeInfo;
  const identifiers: Identifier[] = [];
  let isbn13: string | null = null;
  for (const ii of vi.industryIdentifiers ?? []) {
    if (ii.type === 'ISBN_13' || ii.type === 'ISBN_10') {
      const n = normalizeIsbn(ii.identifier);
      if (n && !isbn13) isbn13 = n;
    } else if (ii.type === 'ISSN') {
      identifiers.push({ id_type: 'ISSN', id_value: ii.identifier });
    }
  }
  if (isbn13) identifiers.unshift({ id_type: 'ISBN', id_value: isbn13 });
  const thumb = vi.imageLinks?.thumbnail ?? vi.imageLinks?.smallThumbnail ?? null;
  return {
    source: 'Google Books',
    sourceId: v.id,
    material_type: vi.printType === 'MAGAZINE' ? 'journal' : 'book',
    title: vi.title ?? '（無題）',
    subtitle: vi.subtitle ?? null,
    publisher: vi.publisher ?? null,
    published_date: normalizeDate(vi.publishedDate),
    extent: vi.pageCount ? `${vi.pageCount}p` : null,
    language: vi.language ?? null,
    list_price: v.saleInfo?.listPrice?.currencyCode === 'JPY' ? v.saleInfo.listPrice.amount ?? null : null,
    cover_url: thumb ? thumb.replace(/^http:/, 'https:').replace('&edge=curl', '') : null,
    authors: (vi.authors ?? []).map((name) => ({ name, role: '著' })),
    identifiers,
    description: vi.description ?? null,
  };
}

export const googleBooksSource: BibSource = {
  id: 'google-books',
  name: 'Google Books',
  supports: (kind) => kind === 'isbn' || kind === 'keyword' || kind === 'issn',
  async search(q, ctx) {
    const term =
      q.kind === 'isbn'
        ? `isbn:${q.value}`
        : q.kind === 'issn'
          ? `issn:${q.value}`
          : [q.value, q.title && `intitle:${q.title}`, q.author && `inauthor:${q.author}`, q.publisher && `inpublisher:${q.publisher}`]
              .filter(Boolean)
              .join(' ');
    const params = new URLSearchParams({ q: term, maxResults: q.kind === 'keyword' ? '20' : '5' });
    if (ctx.googleBooksApiKey) params.set('key', ctx.googleBooksApiKey);
    try {
      const data = await fetchJson<{ totalItems: number; items?: GbVolume[] }>(
        `https://www.googleapis.com/books/v1/volumes?${params}`,
        ctx.signal,
      );
      return (data.items ?? []).map(toCandidate);
    } catch (e) {
      // キーなしの共用枠はすぐ上限に達する。他ソースで補えるので、原因と対処だけ伝える
      if (e instanceof HttpError && e.status === 429 && !ctx.googleBooksApiKey) {
        throw new Error('共用の利用枠が上限です（「データ」画面でAPIキーを設定すると安定します）');
      }
      throw e;
    }
  },
};
