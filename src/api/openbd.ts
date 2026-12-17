/** openBD アダプタ（https://api.openbd.jp/v1/get?isbn=...）— CORS対応でブラウザから直接取得可能 */
import type { ItemAuthor } from '../types';
import { fetchJson, normalizeDate, type BibCandidate, type BibSource } from './types';

interface TextWithKey {
  content?: string;
  collationkey?: string;
}

interface OpenBdRecord {
  summary?: {
    isbn?: string;
    title?: string;
    volume?: string;
    series?: string;
    publisher?: string;
    pubdate?: string;
    cover?: string;
    author?: string;
  };
  onix?: {
    DescriptiveDetail?: {
      TitleDetail?: { TitleElement?: { TitleText?: TextWithKey; Subtitle?: TextWithKey } | { TitleText?: TextWithKey; Subtitle?: TextWithKey }[] };
      Contributor?: { SequenceNumber?: string; ContributorRole?: string[]; PersonName?: TextWithKey }[];
      Collection?: { TitleDetail?: { TitleElement?: { TitleElementLevel?: string; PartNumber?: string; TitleText?: TextWithKey }[] } };
      Extent?: { ExtentType?: string; ExtentValue?: string; ExtentUnit?: string }[];
      Measure?: { MeasureType?: string; Measurement?: string; MeasureUnitCode?: string }[];
      Language?: { LanguageRole?: string; LanguageCode?: string }[];
      Subject?: { SubjectSchemeIdentifier?: string; SubjectCode?: string; SubjectHeadingText?: string }[];
      EditionStatement?: string;
    };
    PublishingDetail?: {
      Imprint?: { ImprintName?: string };
      Publisher?: { PublisherName?: string };
      PublishingDate?: { PublishingDateRole?: string; Date?: string }[];
    };
    ProductSupply?: { SupplyDetail?: { Price?: { PriceType?: string; PriceAmount?: string; CurrencyCode?: string }[] } };
    CollateralDetail?: { TextContent?: { TextType?: string; Text?: string }[] };
  };
}

/** ONIX ContributorRole → 日本語の役割 */
const ROLE_MAP: Record<string, string> = {
  A01: '著', A02: '著', A03: '脚本', A06: '作曲', A08: '写真', A12: '絵', A13: '写真', A38: '原著',
  B01: '編', B09: '編', B11: '編', B20: '編', B06: '訳', B05: '翻案',
  C01: '監修', C99: '監修', A24: '解説', A21: '解説', A15: '序',
};

/** "夏目, 漱石, 1867-1916" → "夏目漱石" のように典拠形の名前を表示形へ整形 */
export function cleanPersonName(raw: string, kana = false): string {
  let s = raw.normalize('NFKC').trim();
  s = s.replace(/,\s*\d{3,4}-(\d{3,4})?\s*$/, ''); // 生没年
  s = s.replace(/,\s*\d{3,4}-?\s*$/, '');
  const parts = s.split(/\s*,\s*/).filter(Boolean);
  if (parts.length >= 2) {
    const isLatin = /^[\x20-\x7e]+$/.test(parts.join(''));
    // 漢字名は連結、カナ・欧文は空白区切り。和名の3つ目以降（「サイエンスライター」等の付記）は落とす
    s = isLatin ? `${parts.slice(1).join(' ')} ${parts[0]}` : kana ? parts.slice(0, 2).join(' ') : parts.slice(0, 2).join('');
  }
  return s.replace(/\s+/g, ' ').trim();
}

function splitTitle(t: string): { title: string; subtitle: string | null } {
  const m = t.match(/^(.+?)\s+:\s+(.+)$/);
  return m ? { title: m[1].trim(), subtitle: m[2].trim() } : { title: t.trim(), subtitle: null };
}

function toCandidate(rec: OpenBdRecord, isbn: string): BibCandidate {
  const s = rec.summary ?? {};
  const dd = rec.onix?.DescriptiveDetail ?? {};
  const te = dd.TitleDetail?.TitleElement;
  const titleEl = Array.isArray(te) ? te[0] : te;
  const rawTitle = titleEl?.TitleText?.content || s.title || '';
  const { title, subtitle } = splitTitle(rawTitle);
  const kanaRaw = titleEl?.TitleText?.collationkey;
  const title_kana = kanaRaw ? splitTitle(kanaRaw).title : null;

  const authors: ItemAuthor[] = [];
  for (const c of dd.Contributor ?? []) {
    const name = c.PersonName?.content;
    if (!name) continue;
    const roleCode = c.ContributorRole?.[0] ?? 'A01';
    authors.push({
      name: cleanPersonName(name),
      name_kana: c.PersonName?.collationkey ? cleanPersonName(c.PersonName.collationkey, true) : null,
      role: ROLE_MAP[roleCode] ?? '著',
    });
  }
  if (!authors.length && s.author) {
    for (const part of s.author.split(/\s+/)) {
      const m = part.match(/^(.+?)(?:／(.+))?$/);
      if (m) authors.push({ name: cleanPersonName(m[1]), role: m[2] ?? '著' });
    }
  }

  const coll = dd.Collection?.TitleDetail?.TitleElement?.[0];
  const pages = dd.Extent?.find((e) => e.ExtentType === '11' || e.ExtentUnit === '03');
  const height = dd.Measure?.find((m) => m.MeasureType === '01');
  const extentParts = [pages?.ExtentValue ? `${pages.ExtentValue}p` : null, height?.Measurement ? `${height.Measurement}${height.MeasureUnitCode ?? 'mm'}` : null].filter(Boolean);
  const price = rec.onix?.ProductSupply?.SupplyDetail?.Price?.find((p) => p.CurrencyCode === 'JPY' || !p.CurrencyCode);
  const pubDate = rec.onix?.PublishingDetail?.PublishingDate?.find((d) => d.PublishingDateRole === '01' || d.PublishingDateRole === '11')?.Date ?? s.pubdate;
  const lang = dd.Language?.find((l) => l.LanguageRole === '01')?.LanguageCode;
  const desc = rec.onix?.CollateralDetail?.TextContent?.find((t) => t.TextType === '03' || t.TextType === '02')?.Text;

  return {
    source: 'openBD',
    sourceId: isbn,
    material_type: 'book',
    title: title || '（無題）',
    subtitle,
    title_kana,
    publisher: rec.onix?.PublishingDetail?.Imprint?.ImprintName || rec.onix?.PublishingDetail?.Publisher?.PublisherName || s.publisher || null,
    published_date: normalizeDate(pubDate),
    edition: dd.EditionStatement ?? null,
    extent: extentParts.join(' ; ') || null,
    // 言語コードが無いときは書名に日本語の文字があれば和書とみなす（洋書を 'ja' にしない）
    language: lang === 'jpn' ? 'ja' : lang === 'eng' ? 'en' : lang ?? (/[぀-ヿ㐀-鿿]/.test(rawTitle) ? 'ja' : null),
    series_title: coll?.TitleText?.content || s.series || null,
    volume: coll?.PartNumber || s.volume || null,
    list_price: price?.PriceAmount ? Number(price.PriceAmount) : null,
    cover_url: s.cover || null,
    authors,
    identifiers: [{ id_type: 'ISBN', id_value: isbn }],
    description: desc ?? null,
  };
}

export const openBdSource: BibSource = {
  id: 'openbd',
  name: 'openBD',
  supports: (kind) => kind === 'isbn',
  async search(q, ctx) {
    const data = await fetchJson<(OpenBdRecord | null)[]>(
      `https://api.openbd.jp/v1/get?isbn=${encodeURIComponent(q.value)}`,
      ctx.signal,
    );
    return data.filter((r): r is OpenBdRecord => !!r).map((r) => toCandidate(r, r.summary?.isbn || q.value));
  },
};
