import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MATERIAL_TYPES, READING_STATUSES, type MaterialType, type ReadingLogDraft, type ReadingStatus } from '../types';
import { compressImage, formatBytes } from '../lib/image';
import { useDbQuery, toast } from '../lib/hooks';
import { getReadingFacets } from '../db/readingRepo';
import { normalizeDateInput } from '../lib/reading';
import { todayIso } from '../lib/format';
import { normalizeIsbn } from '../lib/isbn';
import { CoverImage } from './CoverImage';
import { TagsEditor } from './ItemForm';
import { IconCamera, IconTrash } from './Icons';

interface Props {
  value: ReadingLogDraft;
  onChange: (d: ReadingLogDraft) => void;
  onSubmit: () => void;
  saving?: boolean;
  submitLabel?: string;
  /** 既存の記録（表紙の表示用） */
  existing?: { id: string; has_local_cover: number };
  footerExtra?: ReactNode;
}

export function ReadingForm({ value: d, onChange, onSubmit, saving, submitLabel = '保存', existing, footerExtra }: Props) {
  const { data: facets } = useDbQuery(getReadingFacets, []);
  const set = <K extends keyof ReadingLogDraft>(k: K, v: ReadingLogDraft[K]) => onChange({ ...d, [k]: v });
  const str = (k: keyof ReadingLogDraft) => ({
    value: (d[k] as string | null) ?? '',
    onChange: (e: { target: { value: string } }) => set(k, (e.target.value || null) as never),
  });
  const libs = facets?.libraries ?? [];

  const setStatus = (s: ReadingStatus) => {
    // 「読了・返却済」にしたとき返却日が空なら今日を入れる
    if (s === 'finished' && !d.returned_date) onChange({ ...d, reading_status: s, returned_date: todayIso() });
    else set('reading_status', s);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!d.title.trim()) {
          toast('タイトルは必須です', 'error');
          return;
        }
        onSubmit();
      }}
      className="space-y-5"
    >
      <section>
        <h3 className="section-title">借用・読書の状況</h3>
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1">
          {(Object.entries(READING_STATUSES) as [ReadingStatus, string][]).map(([k, v]) => (
            <button
              key={k}
              type="button"
              onClick={() => setStatus(k)}
              className={`rounded-md px-1 py-2 text-xs sm:text-sm ${d.reading_status === k ? 'bg-white font-semibold text-brand-700 shadow-sm' : 'text-slate-600'}`}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="収蔵館・借りた場所" className="sm:col-span-2">
            <input className="input" list="dl-libraries" {...str('library_name')} placeholder="例：〇〇市立図書館、〇〇大学図書館、研究室、知人" />
            {libs.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {libs.slice(0, 8).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => set('library_name', l)}
                    className={`chip ${d.library_name === l ? 'border-brand-500 bg-brand-50 text-brand-700' : 'hover:bg-slate-50'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
          </Field>
          <Field label="借りた日・読み始めた日">
            <DateField value={d.borrowed_date} onChange={(v) => set('borrowed_date', v)} />
          </Field>
          <Field label="返却期限（任意）">
            <DateField value={d.due_date} onChange={(v) => set('due_date', v)} />
          </Field>
          <Field label="返却日・読了日">
            <DateField value={d.returned_date} onChange={(v) => set('returned_date', v)} />
          </Field>
          <Field label="請求記号・配架メモ（任意）">
            <input className="input" {...str('call_number')} placeholder="例：457.8/ツ" />
          </Field>
        </div>
      </section>

      <section>
        <h3 className="section-title">感想・評価・タグ</h3>
        <div className="space-y-3">
          <div>
            <span className="label">評価（任意・もう一度押すと解除）</span>
            <StarRating value={d.rating} onChange={(v) => set('rating', v)} size="lg" />
          </div>
          <label className="block">
            <span className="label">感想・要約・引用メモ</span>
            <textarea className="input min-h-40 text-base sm:text-sm" rows={8} {...str('review')} placeholder={'例：\n・第2章の〇〇が参考になった（p.58〜）\n・「引用したい一文」p.102'} />
          </label>
          <div>
            <span className="label">タグ</span>
            <TagsEditor tags={d.tags} onChange={(v) => set('tags', v)} suggestions={facets?.tags ?? []} />
          </div>
        </div>
      </section>

      <section>
        <h3 className="section-title">資料種別</h3>
        <div className="flex flex-wrap gap-1.5">
          {(Object.entries(MATERIAL_TYPES) as [MaterialType, string][]).map(([k, v]) => (
            <button
              type="button"
              key={k}
              onClick={() => set('material_type', k)}
              className={`rounded-full border px-3 py-1 text-sm ${d.material_type === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {v}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="section-title">書誌情報</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="タイトル *" className="sm:col-span-2">
            <input className="input text-base" required {...str('title')} />
          </Field>
          <Field label="サブタイトル・特集名">
            <input className="input" {...str('subtitle')} />
          </Field>
          <Field label="タイトルヨミ">
            <input className="input" {...str('title_kana')} placeholder="カタカナ推奨" />
          </Field>
          <Field label="著者・編者（複数は「、」で区切る）" className="sm:col-span-2">
            <input className="input" {...str('authors')} />
          </Field>
          <Field label="出版者（出版社・学会・博物館など）">
            <input className="input" {...str('publisher')} />
          </Field>
          <Field label="出版日（YYYY / YYYY-MM / YYYY-MM-DD）">
            <input className="input" {...str('published_date')} placeholder="2025-03" />
          </Field>
          <Field label="シリーズ・叢書名・雑誌名">
            <input className="input" {...str('series_title')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="巻">
              <input className="input" {...str('volume')} />
            </Field>
            <Field label="号">
              <input className="input" {...str('issue')} />
            </Field>
          </div>
        </div>
      </section>

      <section>
        <h3 className="section-title">識別子</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="ISBN">
            <input
              className="input font-mono"
              inputMode="numeric"
              {...str('isbn')}
              onBlur={(e) => {
                const n = normalizeIsbn(e.target.value);
                if (n && n !== d.isbn) set('isbn', n);
              }}
            />
          </Field>
          <Field label="ISSN">
            <input className="input font-mono" {...str('issn')} />
          </Field>
          <Field label="NCID（CiNii）">
            <input className="input font-mono" {...str('ncid')} />
          </Field>
          <Field label="NDL書誌ID">
            <input className="input font-mono" {...str('ndl_id')} />
          </Field>
          <Field label="DOI・その他ID" className="sm:col-span-2">
            <input className="input font-mono" {...str('other_id')} placeholder="10.xxxx/xxxxx など" />
          </Field>
        </div>
      </section>

      <LogCoverEditor d={d} onChange={onChange} existing={existing} />

      <datalist id="dl-libraries">{libs.map((l) => <option key={l} value={l} />)}</datalist>

      <div className="sticky bottom-16 z-10 -mx-3 flex items-center gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur md:bottom-0 md:mx-0 md:rounded-b-lg">
        {footerExtra}
        <button type="submit" className="btn btn-primary ml-auto px-6" disabled={saving}>
          {saving ? '保存中…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

/** 年月だけ・年月日どちらも入力できる日付欄（カレンダーと「今日」ボタン付き） */
export function DateField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const full = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  return (
    <div className="flex gap-1">
      <input
        className="input min-w-0"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={(e) => {
          const n = normalizeDateInput(e.target.value);
          onChange(n || null);
        }}
        placeholder="YYYY-MM-DD（年月だけでも可）"
        inputMode="numeric"
      />
      <label className="btn relative shrink-0 cursor-pointer px-2" title="カレンダーから選ぶ">
        📅
        <input
          type="date"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={full}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          aria-label="カレンダーから選ぶ"
        />
      </label>
      <button type="button" className="btn shrink-0 px-2 text-xs" onClick={() => onChange(todayIso())}>
        今日
      </button>
    </div>
  );
}

/** 5段階の星評価。同じ星をもう一度押すと解除 */
export function StarRating({ value, onChange, size = 'md' }: { value: number | null; onChange?: (v: number | null) => void; size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'text-2xl px-0.5' : size === 'md' ? 'text-lg' : 'text-xs';
  if (!onChange) {
    if (!value) return null;
    return (
      <span className={`${cls} leading-none tracking-tight text-amber-500`} aria-label={`評価 ${value} / 5`}>
        {'★'.repeat(value)}
        <span className="text-slate-300">{'★'.repeat(5 - value)}</span>
      </span>
    );
  }
  return (
    <div className="flex items-center" role="radiogroup" aria-label="評価">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}つ星`}
          className={`${cls} leading-none ${value && n <= value ? 'text-amber-500' : 'text-slate-300 hover:text-amber-300'}`}
          onClick={() => onChange(value === n ? null : n)}
        >
          ★
        </button>
      ))}
      {value ? <span className="ml-2 text-xs text-slate-500">{value} / 5</span> : <span className="ml-2 text-xs text-slate-400">未評価</span>}
    </div>
  );
}

// ---------------------------------------------------------------- 表紙（蔵書と同じ WebP 圧縮）

function LogCoverEditor({ d, onChange, existing }: { d: ReadingLogDraft; onChange: (d: ReadingLogDraft) => void; existing?: Props['existing'] }) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (d.coverBlob instanceof Blob ? URL.createObjectURL(d.coverBlob) : null), [d.coverBlob]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const blob = await compressImage(f, { maxEdge: 600, quality: 0.75 });
      onChange({ ...d, coverBlob: blob });
      toast(`表紙を圧縮しました：${formatBytes(f.size)} → ${formatBytes(blob.size)}`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const hasLocal = d.coverBlob === undefined ? existing?.has_local_cover ?? 0 : d.coverBlob ? 1 : 0;
  const previewUrl = d.coverBlob instanceof Blob ? preview : d.coverBlob === null ? d.cover_url : undefined;

  return (
    <section>
      <h3 className="section-title">表紙画像</h3>
      <div className="flex gap-4">
        <CoverImage
          itemId={existing?.id ?? 'new-log'}
          source="log"
          hasLocal={hasLocal}
          url={d.cover_url}
          title={d.title || '表紙'}
          materialType={d.material_type}
          previewUrl={previewUrl}
          className="w-24 shrink-0"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => cameraRef.current?.click()} disabled={busy}>
              <IconCamera width={16} height={16} /> 撮影
            </button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              画像を選択
            </button>
            {!!hasLocal && (
              <button type="button" className="btn btn-danger" onClick={() => onChange({ ...d, coverBlob: null })}>
                <IconTrash width={16} height={16} /> 撮影画像を削除
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">長辺600px・WebPに自動圧縮して保存します。{busy && ' 圧縮中…'}</p>
          <label className="block">
            <span className="label">外部書影URL</span>
            <input className="input text-xs" value={d.cover_url ?? ''} onChange={(e) => onChange({ ...d, cover_url: e.target.value || null })} placeholder="https://..." />
          </label>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
      </div>
    </section>
  );
}
