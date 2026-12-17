/** ISBN / JAN / ISSN 関連ユーティリティ */

export function digitsOnly(s: string): string {
  return s.normalize('NFKC').replace(/[^0-9Xx]/g, '').toUpperCase();
}

export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

export function isValidIsbn10(code: string): boolean {
  if (!/^\d{9}[\dX]$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (code[i] === 'X' ? 10 : Number(code[i])) * (10 - i);
  return sum % 11 === 0;
}

export function isbn10to13(isbn10: string): string {
  const base = '978' + isbn10.slice(0, 9);
  return base + ean13CheckDigit(base);
}

/** 入力文字列を ISBN-13 に正規化（不正なら null） */
export function normalizeIsbn(input: string): string | null {
  const d = digitsOnly(input);
  if (d.length === 13 && /^97[89]/.test(d) && isValidEan13(d)) return d;
  if (d.length === 10 && isValidIsbn10(d)) return isbn10to13(d);
  return null;
}

export function isIsbn13(code: string): boolean {
  return /^97[89]\d{10}$/.test(code) && isValidEan13(code);
}

/**
 * 日本の定期刊行物JANコード（雑誌コード）判定。
 * 従来の 4910 に加え、2026年1月以降の4桁目変更（4912 など）を想定して 491[0-9] を許容。
 */
export function isMagazineJan(code: string): boolean {
  return /^491\d{10}$/.test(code) && isValidEan13(code);
}

/** 雑誌JANから雑誌コード（5桁）を取り出す。同一誌の判定に使う */
export function magazineCodeOf(jan: string): string | null {
  if (!isMagazineJan(jan)) return null;
  return jan.slice(4, 9);
}

/** 書籍JANの2段目（192/191 から始まる分類・価格コード）判定 */
export function isBookPriceCode(code: string): boolean {
  return /^19[12]\d{10}$/.test(code);
}

export type ScanKind = 'isbn' | 'magazine' | 'ignored' | 'unknown';

export function classifyBarcode(raw: string): { kind: ScanKind; code: string } {
  const code = digitsOnly(raw);
  if (isIsbn13(code)) return { kind: 'isbn', code };
  if (isMagazineJan(code)) return { kind: 'magazine', code };
  if (isBookPriceCode(code)) return { kind: 'ignored', code };
  return { kind: 'unknown', code };
}

export function isValidIssn(input: string): boolean {
  const d = digitsOnly(input);
  if (!/^\d{7}[\dX]$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(d[i]) * (8 - i);
  const c = (11 - (sum % 11)) % 11;
  return (c === 10 ? 'X' : String(c)) === d[7];
}

export function formatIssn(input: string): string {
  const d = digitsOnly(input);
  return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4)}` : input;
}

/** NCID 形式（例: AN00000000, BA12345678） */
export function looksLikeNcid(input: string): boolean {
  return /^[A-Z]{2}\d{7}[\dX]$/i.test(input.trim());
}

export function formatIsbn13(isbn: string): string {
  if (!/^\d{13}$/.test(isbn)) return isbn;
  return `${isbn.slice(0, 3)}-${isbn.slice(3, 4)}-${isbn.slice(4, 12)}-${isbn.slice(12)}`;
}
