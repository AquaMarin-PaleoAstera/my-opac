import type { ItemDraft, ItemFull, MaterialType } from '../types';
import type { BibCandidate } from '../api/types';

export function emptyDraft(material_type: MaterialType = 'book'): ItemDraft {
  return {
    material_type,
    title: '',
    subtitle: null,
    title_kana: null,
    publisher: null,
    published_date: null,
    edition: null,
    extent: null,
    language: 'ja',
    series_title: null,
    volume: null,
    issue: null,
    event_info: null,
    acquisition_type: null,
    acquired_date: null,
    acquired_from: null,
    price: null,
    currency: 'JPY',
    list_price: null,
    status: 'owned',
    location: null,
    lent_to: null,
    ndc: null,
    notes: null,
    review: null,
    cover_url: null,
    custom_json: '{}',
    identifiers: [],
    authors: [],
    tags: [],
  };
}

export function draftFromItem(it: ItemFull): ItemDraft {
  const { created_at: _c, updated_at: _u, has_local_cover: _h, ...rest } = it;
  return { ...rest };
}

/** 書誌に言語が無いとき、書名の文字から推定（かな・漢字→ja、ラテン文字のみ→en）。判断できなければ null */
export function guessLanguage(title: string): string | null {
  if (/[぀-ヿ㐀-鿿]/.test(title)) return 'ja';
  if (/[A-Za-z]/.test(title) && /^[\p{Script=Latin}\d\s\p{P}\p{S}]+$/u.test(title)) return 'en';
  return null;
}

/** 外部APIの候補をフォームへ反映（入手・所蔵情報は維持） */
export function applyCandidate(base: ItemDraft, c: BibCandidate): ItemDraft {
  const pick = <T,>(v: T | null | undefined, fallback: T): T => (v === undefined || v === null || v === '' ? fallback : v);
  const identifiers = [...base.identifiers];
  for (const id of c.identifiers) {
    if (!identifiers.some((x) => x.id_type === id.id_type && x.id_value === id.id_value)) identifiers.push(id);
  }
  return {
    ...base,
    material_type: c.material_type ?? base.material_type,
    title: c.title || base.title,
    subtitle: pick(c.subtitle, base.subtitle),
    title_kana: pick(c.title_kana, base.title_kana),
    publisher: pick(c.publisher, base.publisher),
    published_date: pick(c.published_date, base.published_date),
    edition: pick(c.edition, base.edition),
    extent: pick(c.extent, base.extent),
    language: pick(c.language ?? guessLanguage(c.title), base.language),
    series_title: pick(c.series_title, base.series_title),
    volume: pick(c.volume, base.volume),
    issue: pick(c.issue, base.issue),
    list_price: pick(c.list_price, base.list_price),
    ndc: pick(c.ndc, base.ndc),
    cover_url: pick(c.cover_url, base.cover_url),
    authors: c.authors.length ? c.authors : base.authors,
    identifiers,
  };
}

export function parseCustom(json: string | null | undefined): [string, string][] {
  try {
    const o = JSON.parse(json || '{}');
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      return Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function stringifyCustom(entries: [string, string][]): string {
  const o: Record<string, string> = {};
  for (const [k, v] of entries) {
    const key = k.trim();
    if (key) o[key] = v;
  }
  return JSON.stringify(o);
}
