/**
 * SNS共有用の画像生成（Canvas API 直描画。外部ライブラリ不要）
 *
 * 書影の取得順: ローカル保存書影 → 外部URL（CORS 可なら）→ タイトル・出版社入りのデザイン代替表紙。
 * 外部画像が CORS 等で読み込めなくても例外にせず、必ず画像出力が成功する。
 */
import { getCover } from '../../db/repo';
import type { MaterialType } from '../../types';
import { MATERIAL_TYPES } from '../../types';
import { FIELD_MAP, creditText, defaultListTitle, type FieldDef, type ShareRow } from './fields';

export type ImageLayout = 'shelf' | 'list';
export type ImageFormat = 'png' | 'jpeg';

export interface ImageOptions {
  layout: ImageLayout;
  format: ImageFormat;
  /** 出力幅（CSS px。実ピクセルは width × scale） */
  width: number;
  scale: number;
  title: string;
  note: string;
  fields: FieldDef[];
}

export interface ImagePage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

export interface ImageResult {
  pages: ImagePage[];
  /** 代替表紙を使った冊数（書影が取得できなかった） */
  fallbackCount: number;
}

const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI",Meiryo,system-ui,sans-serif';
const BRAND = '#1e3a5f';
const BRAND_DARK = '#10223a';
const MAX_PAGE_HEIGHT = 2200;

const TYPE_GRADIENTS: Record<MaterialType, [string, string]> = {
  book: ['#64748b', '#334155'],
  journal: ['#059669', '#065f46'],
  catalog: ['#4f46e5', '#3730a3'],
  doujin: ['#f43f5e', '#be123c'],
  offprint: ['#d97706', '#92400e'],
  other: ['#71717a', '#3f3f46'],
};

type Drawable = ImageBitmap | HTMLImageElement;

// ---------------------------------------------------------------- 書影の取得

async function blobToDrawable(blob: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // decode 済みなので解放して問題ない
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

async function fetchExternal(url: string): Promise<Blob> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size < 200) throw new Error('not an image');
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

/** 取得できなければ null（例外を投げない） */
async function loadCover(r: ShareRow): Promise<Drawable | null> {
  const it = r.raw;
  if (it.has_local_cover) {
    try {
      const c = await getCover(it.id);
      if (c) return await blobToDrawable(new Blob([c.image_blob as BlobPart], { type: c.mime_type }));
    } catch {
      /* 次の手段へ */
    }
  }
  if (it.cover_url) {
    try {
      return await blobToDrawable(await fetchExternal(it.cover_url));
    } catch {
      /* CORS 制限・オフライン等 → 代替表紙 */
    }
  }
  return null;
}

async function loadAllCovers(rows: ShareRow[], onProgress?: (done: number, total: number) => void): Promise<(Drawable | null)[]> {
  const out: (Drawable | null)[] = new Array(rows.length).fill(null);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < rows.length) {
      const i = next++;
      out[i] = await loadCover(rows[i]);
      onProgress?.(++done, rows.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
  return out;
}

// ---------------------------------------------------------------- 描画ヘルパー

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  const chars = [...text];
  let cur = '';
  for (let i = 0; i < chars.length; i++) {
    if (cur && ctx.measureText(cur + chars[i]).width > maxWidth) {
      if (lines.length === maxLines - 1) {
        // 最終行：残りをすべて含めて省略記号で締める
        lines.push(ellipsize(ctx, cur + chars.slice(i).join(''), maxWidth));
        return lines;
      }
      lines.push(cur);
      cur = '';
    }
    cur += chars[i];
  }
  if (cur) lines.push(cur);
  return lines;
}
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = [...text.replace(/…$/, '')];
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
  return chars.join('') + '…';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawFallbackCover(ctx: CanvasRenderingContext2D, r: ShareRow, x: number, y: number, w: number, h: number) {
  const it = r.raw;
  const [c1, c2] = TYPE_GRADIENTS[it.material_type] ?? TYPE_GRADIENTS.other;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x, y, Math.max(4, w * 0.05), h); // 背表紙風のライン
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  const pad = Math.max(8, w * 0.09);
  const fs = Math.max(13, Math.min(24, w * 0.115));
  ctx.font = `700 ${fs}px ${FONT}`;
  const lines = wrapLines(ctx, it.title, w - pad * 2, Math.max(2, Math.floor((h * 0.62) / (fs * 1.3))));
  lines.forEach((ln, i) => ctx.fillText(ln, x + pad, y + pad + i * fs * 1.3));
  const small = Math.max(10, fs * 0.68);
  ctx.font = `400 ${small}px ${FONT}`;
  ctx.globalAlpha = 0.88;
  ctx.textBaseline = 'alphabetic';
  const foot = it.publisher ? ellipsize(ctx, it.publisher, w - pad * 2) : MATERIAL_TYPES[it.material_type] ?? '';
  ctx.fillText(foot, x + pad, y + h - pad);
  ctx.restore();
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: Drawable, x: number, y: number, w: number, h: number) {
  const iw = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const ih = 'naturalHeight' in img ? img.naturalHeight : img.height;
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  ctx.clip();
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(x, y, w, h);
  // 全体が見えるよう contain（余白は淡色）
  const s = Math.min(w / iw, h / ih);
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
  ctx.strokeStyle = 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6);
  ctx.stroke();
}

interface PageCtx {
  title: string;
  note: string;
  count: number;
  page: number;
  pages: number;
}

const HEADER_H = 132;
const FOOTER_H = 52;

function drawHeader(ctx: CanvasRenderingContext2D, W: number, p: PageCtx) {
  const g = ctx.createLinearGradient(0, 0, W, HEADER_H);
  g.addColorStop(0, BRAND_DARK);
  g.addColorStop(1, BRAND);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HEADER_H);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 42px ${FONT}`;
  const title = ellipsize(ctx, p.title || defaultListTitle(), W - 80 - 200);
  ctx.fillText(title, 40, p.note ? 62 : 78);
  if (p.note) {
    ctx.font = `400 21px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillText(ellipsize(ctx, p.note, W - 80 - 200), 40, 102);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff';
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText(`${p.count} 冊`, W - 40, 62);
  ctx.font = `400 18px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  if (p.pages > 1) ctx.fillText(`${p.page} / ${p.pages}`, W - 40, 96);
  ctx.textAlign = 'left';
}

function drawFooter(ctx: CanvasRenderingContext2D, H: number) {
  ctx.fillStyle = '#94a3b8';
  ctx.font = `400 16px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(creditText(), 40, H - 20);
}

function newCanvas(W: number, H: number, scale: number, format: ImageFormat) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = format === 'jpeg' ? '#ffffff' : '#f8fafc'; // JPEG は透過不可
  ctx.fillRect(0, 0, W, H);
  return { canvas, ctx };
}

function toBlob(canvas: HTMLCanvasElement, format: ImageFormat): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像の生成に失敗しました（画像が大きすぎる可能性があります。幅や冊数を減らしてください）'))), format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92),
  );
}

// ---------------------------------------------------------------- レイアウト

const has = (fields: FieldDef[], key: keyof typeof FIELD_MAP) => fields.some((f) => f.key === key);

async function renderShelf(rows: ShareRow[], covers: (Drawable | null)[], o: ImageOptions): Promise<ImagePage[]> {
  const W = o.width;
  const pad = 40;
  const n = rows.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5;
  const gap = 24;
  const tileW = (W - pad * 2 - gap * (cols - 1)) / cols;
  const coverH = Math.round((tileW * 4) / 3);
  const textH = 78;
  const tileH = coverH + textH;
  const rowsPerPage = Math.max(1, Math.floor((MAX_PAGE_HEIGHT - HEADER_H - FOOTER_H - pad) / (tileH + gap)));
  const perPage = cols * rowsPerPage;
  const pages = Math.ceil(n / perPage);
  const showAuthor = has(o.fields, 'authors');
  const showVol = has(o.fields, 'volume');
  const out: ImagePage[] = [];

  for (let p = 0; p < pages; p++) {
    const slice = rows.slice(p * perPage, (p + 1) * perPage);
    const rowCount = Math.ceil(slice.length / cols);
    const H = HEADER_H + pad + rowCount * (tileH + gap) - gap + pad + FOOTER_H - 20;
    const { canvas, ctx } = newCanvas(W, H, o.scale, o.format);
    drawHeader(ctx, W, { title: o.title, note: o.note, count: n, page: p + 1, pages });
    slice.forEach((r, i) => {
      const x = pad + (i % cols) * (tileW + gap);
      const y = HEADER_H + pad + Math.floor(i / cols) * (tileH + gap);
      const cv = covers[p * perPage + i];
      if (cv) drawCoverImage(ctx, cv, x, y, tileW, coverH);
      else drawFallbackCover(ctx, r, x, y, tileW, coverH);
      ctx.fillStyle = '#0f172a';
      ctx.textBaseline = 'top';
      ctx.font = `700 ${cols >= 5 ? 17 : 19}px ${FONT}`;
      const vol = showVol ? FIELD_MAP.volume.get(r) : '';
      const lines = wrapLines(ctx, vol ? `${r.raw.title} ${vol}` : r.raw.title, tileW, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, x, y + coverH + 10 + li * 24));
      if (showAuthor) {
        const a = FIELD_MAP.authors.get(r);
        if (a) {
          ctx.fillStyle = '#64748b';
          ctx.font = `400 15px ${FONT}`;
          ctx.fillText(ellipsize(ctx, a, tileW), x, y + coverH + 10 + lines.length * 24 + 2);
        }
      }
    });
    drawFooter(ctx, H);
    const blob = await toBlob(canvas, o.format);
    out.push({ blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height });
  }
  return out;
}

async function renderList(rows: ShareRow[], o: ImageOptions): Promise<ImagePage[]> {
  const W = o.width;
  const pad = 40;
  const rowH = 92;
  const perPage = Math.max(1, Math.floor((MAX_PAGE_HEIGHT - HEADER_H - FOOTER_H - pad) / rowH));
  const n = rows.length;
  const pages = Math.ceil(n / perPage);
  const f = o.fields;
  // 左: タイトル/著者/補足、右: 出版社・年・巻号
  const showAuthor = has(f, 'authors');
  const rightKeys = (['publisher', 'published_date', 'series', 'volume'] as const).filter((k) => has(f, k));
  const extraFields = f.filter((x) => !['title', 'subtitle', 'authors', 'publisher', 'published_date', 'series', 'volume'].includes(x.key));
  const out: ImagePage[] = [];

  for (let p = 0; p < pages; p++) {
    const slice = rows.slice(p * perPage, (p + 1) * perPage);
    const H = HEADER_H + 20 + slice.length * rowH + FOOTER_H;
    const { canvas, ctx } = newCanvas(W, H, o.scale, o.format);
    drawHeader(ctx, W, { title: o.title, note: o.note, count: n, page: p + 1, pages });
    const rightW = rightKeys.length ? Math.min(360, W * 0.32) : 0;
    const leftW = W - pad * 2 - rightW - (rightW ? 24 : 0) - 44;
    slice.forEach((r, i) => {
      const y = HEADER_H + 20 + i * rowH;
      if (i % 2 === 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(pad - 12, y, W - pad * 2 + 24, rowH);
      }
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad - 12, y + rowH - 0.5);
      ctx.lineTo(W - pad + 12, y + rowH - 0.5);
      ctx.stroke();

      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `400 16px ${FONT}`;
      ctx.fillText(String(p * perPage + i + 1), pad, y + 36);

      const x0 = pad + 44;
      const title = [r.raw.title, f.some((x) => x.key === 'subtitle') ? r.raw.subtitle : ''].filter(Boolean).join(' ― ');
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 23px ${FONT}`;
      ctx.fillText(ellipsize(ctx, title, leftW), x0, y + 36);
      ctx.font = `400 17px ${FONT}`;
      ctx.fillStyle = '#475569';
      const sub = showAuthor ? FIELD_MAP.authors.get(r) : '';
      if (sub) ctx.fillText(ellipsize(ctx, sub, leftW), x0, y + 62);
      const extra = extraFields.map((x) => x.get(r) && `${x.label}: ${x.get(r)}`).filter(Boolean).join(' ｜ ');
      if (extra) {
        ctx.font = `400 15px ${FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.fillText(ellipsize(ctx, extra, leftW), x0, y + (sub ? 82 : 62));
      }
      if (rightKeys.length) {
        const rx = W - pad;
        ctx.textAlign = 'right';
        const line1 = [has(f, 'publisher') && r.raw.publisher].filter(Boolean).join('');
        const line2 = [has(f, 'published_date') && r.raw.published_date, has(f, 'volume') && FIELD_MAP.volume.get(r), has(f, 'series') && r.raw.series_title]
          .filter(Boolean)
          .join('  ');
        ctx.fillStyle = '#1e3a5f';
        ctx.font = `600 18px ${FONT}`;
        if (line1) ctx.fillText(ellipsize(ctx, line1, rightW), rx, y + 40);
        ctx.fillStyle = '#64748b';
        ctx.font = `400 16px ${FONT}`;
        if (line2) ctx.fillText(ellipsize(ctx, line2, rightW), rx, y + 66);
        ctx.textAlign = 'left';
      }
    });
    drawFooter(ctx, H);
    const blob = await toBlob(canvas, o.format);
    out.push({ blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height });
  }
  return out;
}

/** 共有用画像を生成する。冊数が多い場合は複数枚に分割する */
export async function renderShareImages(rows: ShareRow[], o: ImageOptions, onProgress?: (msg: string) => void): Promise<ImageResult> {
  if (rows.length === 0) return { pages: [], fallbackCount: 0 };
  let covers: (Drawable | null)[] = [];
  let fallbackCount = 0;
  if (o.layout === 'shelf') {
    covers = await loadAllCovers(rows, (d, t) => onProgress?.(`書影を取得中… ${d}/${t}`));
    fallbackCount = covers.filter((c) => !c).length;
  }
  onProgress?.('画像を生成中…');
  // 描画前に描画フォントの読み込みを待つ
  try {
    await document.fonts?.load(`700 20px ${FONT}`);
  } catch {
    /* ignore */
  }
  const pages = o.layout === 'shelf' ? await renderShelf(rows, covers, o) : await renderList(rows, o);
  for (const c of covers) if (c && 'close' in c) c.close();
  return { pages, fallbackCount };
}
