// アプリアイコン生成（依存なし）。1つの図案定義から favicon.svg と各サイズの PNG を書き出す。
//   npm run icons
// 図案を変えたいときは SHAPES / BG を編集して再実行してください。
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------- 図案（64×64 座標系）

const BG = { top: '#2f5d8a', bottom: '#10223a', radius: 14 };

/** 本棚に並ぶ本（汎用的な「蔵書」モチーフ） */
const SHAPES = [
  // 本A（白）
  { type: 'rect', x: 14, y: 16, w: 8.5, h: 31, r: 1.4, fill: '#f8fafc' },
  { type: 'rect', x: 14, y: 20, w: 8.5, h: 1.6, r: 0, fill: '#94a3b8' },
  { type: 'rect', x: 14, y: 41.4, w: 8.5, h: 1.6, r: 0, fill: '#94a3b8' },
  // 本B（水色）
  { type: 'rect', x: 24.5, y: 21, w: 8, h: 26, r: 1.4, fill: '#7dd3fc' },
  { type: 'rect', x: 24.5, y: 25, w: 8, h: 1.5, r: 0, fill: '#0284c7' },
  // 本C（金）
  { type: 'rect', x: 34.5, y: 13, w: 6.5, h: 34, r: 1.4, fill: '#fbbf24' },
  { type: 'rect', x: 34.5, y: 17, w: 6.5, h: 1.5, r: 0, fill: '#b45309' },
  // 本D（斜めに立てかけた本）
  { type: 'poly', pts: [[43, 19.6], [48, 18.4], [52.4, 46.2], [47.4, 47.4]], fill: '#f8fafc' },
  // 棚板
  { type: 'rect', x: 11, y: 47.5, w: 42, h: 3, r: 1.5, fill: '#e2e8f0' },
];

// ---------------------------------------------------------------- SVG

function svg() {
  const el = SHAPES.map((s) =>
    s.type === 'rect'
      ? `  <rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"${s.r ? ` rx="${s.r}"` : ''} fill="${s.fill}"/>`
      : `  <path d="M${s.pts.map((p) => p.join(' ')).join('L')}Z" fill="${s.fill}"/>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${BG.top}"/>
      <stop offset="1" stop-color="${BG.bottom}"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="${BG.radius}" fill="url(#bg)"/>
${el.join('\n')}
</svg>
`;
}

// ---------------------------------------------------------------- PNG ラスタライズ

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function inRoundRect(x, y, rx, ry, w, h, r) {
  if (x < rx || y < ry || x > rx + w || y > ry + h) return false;
  if (!r) return true;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const BG_TOP = hex(BG.top);
const BG_BOTTOM = hex(BG.bottom);

/**
 * fullBleed=true: 四隅まで背景で塗る（maskable / apple-touch-icon。角丸はOS側で付く）
 * 図案は中央 78% に縮小してセーフゾーン内に収める。
 */
function colorAt(u, v, fullBleed) {
  if (fullBleed) {
    u = (u - 32) / 0.78 + 32;
    v = (v - 32) / 0.78 + 32;
  } else if (!inRoundRect(u, v, 0, 0, 64, 64, BG.radius)) return null;
  // 図形は後に定義したものほど手前（SVG と同じ重なり順）
  for (let i = SHAPES.length - 1; i >= 0; i--) {
    const s = SHAPES[i];
    const hit = s.type === 'rect' ? inRoundRect(u, v, s.x, s.y, s.w, s.h, s.r) : inPoly(u, v, s.pts);
    if (hit) return hex(s.fill);
  }
  const t = Math.min(1, Math.max(0, fullBleed ? (v - 32) * 0.78 / 64 + 0.5 : v / 64));
  return BG_TOP.map((c, k) => Math.round(c + (BG_BOTTOM[k] - c) * t));
}

function png(size, fullBleed = false) {
  const ss = 4; // スーパーサンプリング（アンチエイリアス）
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const c = colorAt(((x + (sx + 0.5) / ss) / size) * 64, ((y + (sy + 0.5) / ss) / size) * 64, fullBleed);
          if (c) {
            r += c[0]; g += c[1]; b += c[2]; a += 1;
          }
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0;
      raw[o + 1] = a ? g / a : 0;
      raw[o + 2] = a ? b / a : 0;
      raw[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public', { recursive: true });
writeFileSync('public/favicon.svg', svg());
writeFileSync('public/icon-192.png', png(192));
writeFileSync('public/icon-512.png', png(512));
writeFileSync('public/icon-maskable-512.png', png(512, true));
writeFileSync('public/apple-touch-icon.png', png(180, true));
// 旧ファイル名の後始末
for (const f of ['public/pwa-192.png', 'public/pwa-512.png']) rmSync(f, { force: true });
console.log('icons generated: favicon.svg, icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png');
