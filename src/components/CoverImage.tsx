import { useEffect, useState } from 'react';
import { getCover } from '../db/repo';
import { getReadingLogCover } from '../db/readingRepo';
import { onDbChange } from '../db/client';
import { MATERIAL_TYPES, type MaterialType } from '../types';

// itemId → objectURL のキャッシュ（DB変更時に破棄）
const cache = new Map<string, Promise<string | null>>();
let version = 0;
onDbChange(() => {
  version++;
  for (const p of cache.values()) void p.then((u) => u && URL.revokeObjectURL(u));
  cache.clear();
});

/** source: 'item' は蔵書の covers、'log' は読書記録の reading_log_covers */
function loadLocalCover(itemId: string, source: 'item' | 'log' = 'item'): Promise<string | null> {
  const key = `${source}:${itemId}`;
  let p = cache.get(key);
  if (!p) {
    const get = source === 'log' ? getReadingLogCover : getCover;
    p = get(itemId).then((c) => (c ? URL.createObjectURL(new Blob([c.image_blob as BlobPart], { type: c.mime_type })) : null));
    cache.set(key, p);
  }
  return p;
}

const TYPE_COLORS: Record<MaterialType, string> = {
  book: 'from-slate-500 to-slate-700',
  journal: 'from-emerald-600 to-emerald-800',
  catalog: 'from-indigo-600 to-indigo-800',
  doujin: 'from-rose-500 to-rose-700',
  offprint: 'from-amber-600 to-amber-800',
  other: 'from-zinc-500 to-zinc-700',
};

interface Props {
  itemId: string;
  hasLocal: number | boolean;
  url: string | null;
  title: string;
  materialType: MaterialType;
  className?: string;
  /** 編集中のプレビュー用（優先表示） */
  previewUrl?: string | null;
  /** 印刷用など、遅延読み込みを避けたいとき */
  eager?: boolean;
  /** ローカル表紙の保存先（既定は蔵書。読書記録は 'log'） */
  source?: 'item' | 'log';
}

export function CoverImage({ itemId, hasLocal, url, title, materialType, className = '', previewUrl, eager, source = 'item' }: Props) {
  const [src, setSrc] = useState<string | null>(previewUrl ?? null);
  const [failed, setFailed] = useState(false);
  const [v, setV] = useState(version);

  useEffect(() => onDbChange(() => setV(version)), []);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (previewUrl !== undefined) {
      setSrc(previewUrl);
      return;
    }
    if (hasLocal) {
      loadLocalCover(itemId, source).then((u) => alive && setSrc(u ?? url));
    } else {
      setSrc(url);
    }
    return () => {
      alive = false;
    };
  }, [itemId, hasLocal, url, previewUrl, v, source]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={title}
        loading={eager ? 'eager' : 'lazy'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`aspect-[3/4] rounded bg-slate-100 object-cover shadow-sm ${className}`}
      />
    );
  }
  return (
    <div className={`flex aspect-[3/4] flex-col justify-between overflow-hidden rounded bg-gradient-to-br p-1.5 text-white shadow-sm ${TYPE_COLORS[materialType] ?? TYPE_COLORS.other} ${className}`}>
      <span className="line-clamp-4 text-[11px] font-bold leading-tight">{title}</span>
      <span className="text-[9px] opacity-80">{MATERIAL_TYPES[materialType] ?? ''}</span>
    </div>
  );
}
