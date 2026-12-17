import type { Identifier, ItemRow } from '../types';
import { formatIsbn13 } from './isbn';

export function yen(n: number | null | undefined, currency = 'JPY'): string {
  if (n === null || n === undefined) return '';
  if (currency && currency !== 'JPY') return `${n.toLocaleString()} ${currency}`;
  return `¥${n.toLocaleString()}`;
}

/** 巻号表示：「110巻 2号」→ 短縮表記 */
export function volIssue(it: Pick<ItemRow, 'volume' | 'issue'>): string {
  const parts: string[] = [];
  if (it.volume) parts.push(/^\d+$/.test(it.volume) ? `${it.volume}巻` : it.volume);
  if (it.issue) parts.push(/^\d+$/.test(it.issue) ? `${it.issue}号` : it.issue);
  return parts.join(' ');
}

export function displayIdentifier(i: Identifier): string {
  if (i.id_type === 'ISBN') return formatIsbn13(i.id_value);
  return i.id_value;
}

export interface ExternalLink {
  label: string;
  url: string;
  note?: string;
}

/** 詳細画面の外部リンクを識別子から自動生成 */
export function externalLinks(identifiers: Identifier[]): ExternalLink[] {
  const links: ExternalLink[] = [];
  const isbns = identifiers.filter((i) => i.id_type === 'ISBN').map((i) => i.id_value);
  const ncids = identifiers.filter((i) => i.id_type === 'NCID').map((i) => i.id_value);
  const ndls = identifiers.filter((i) => i.id_type === 'NDL').map((i) => i.id_value);
  const issns = identifiers.filter((i) => i.id_type === 'ISSN').map((i) => i.id_value);
  const dois = identifiers.filter((i) => i.id_type === 'DOI').map((i) => i.id_value);

  for (const isbn of isbns) {
    links.push({ label: 'Books（出版書誌データベース）', url: `https://www.books.or.jp/book-details/${isbn}`, note: isbn });
  }
  for (const ncid of ncids) {
    links.push({ label: 'CiNii Research', url: `https://cir.nii.ac.jp/all?q=${encodeURIComponent(ncid)}`, note: ncid });
    links.push({ label: 'CiNii Books', url: `https://ci.nii.ac.jp/ncid/${encodeURIComponent(ncid)}`, note: ncid });
  }
  for (const ndl of ndls) {
    links.push({ label: 'NDLサーチ', url: `https://ndlsearch.ndl.go.jp/books/R100000002-I${encodeURIComponent(ndl)}`, note: `NDL ${ndl}` });
  }
  if (!ndls.length) {
    for (const isbn of isbns) {
      links.push({ label: 'NDLサーチ', url: `https://ndlsearch.ndl.go.jp/search?cs=bib&keyword=${isbn}`, note: isbn });
    }
  }
  for (const issn of issns) {
    links.push({ label: 'CiNii Research（ISSN）', url: `https://cir.nii.ac.jp/all?q=${encodeURIComponent(issn)}`, note: issn });
    links.push({ label: 'NDLサーチ（ISSN）', url: `https://ndlsearch.ndl.go.jp/search?cs=bib&keyword=${encodeURIComponent(issn)}`, note: issn });
  }
  for (const doi of dois) {
    links.push({ label: 'DOI', url: `https://doi.org/${doi}`, note: doi });
  }
  return links;
}

export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 巻号を数値優先で比較 */
export function compareVolIssue(a: Pick<ItemRow, 'volume' | 'issue' | 'published_date'>, b: Pick<ItemRow, 'volume' | 'issue' | 'published_date'>): number {
  const n = (s: string | null) => {
    const m = s?.match(/\d+/);
    return m ? Number(m[0]) : Number.POSITIVE_INFINITY;
  };
  return (
    n(a.volume) - n(b.volume) ||
    (a.volume ?? '').localeCompare(b.volume ?? '') ||
    n(a.issue) - n(b.issue) ||
    (a.issue ?? '').localeCompare(b.issue ?? '') ||
    (a.published_date ?? '').localeCompare(b.published_date ?? '')
  );
}
