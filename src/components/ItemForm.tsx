import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ACQUISITION_TYPES, AUTHOR_ROLES, ID_TYPES, MATERIAL_TYPES, STATUSES,
  type ItemDraft, type MaterialType, type ItemAuthor, type Identifier,
} from '../types';
import { compressImage, formatBytes } from '../lib/image';
import { useSettings } from '../lib/settings';
import { useDbQuery, toast } from '../lib/hooks';
import { getFacets } from '../db/repo';
import { parseCustom, stringifyCustom } from '../lib/draft';
import { CoverImage } from './CoverImage';
import { IconCamera, IconTrash, IconX, IconPlus } from './Icons';
import { todayIso } from '../lib/format';
import { normalizeIsbn } from '../lib/isbn';

interface Props {
  value: ItemDraft;
  onChange: (d: ItemDraft) => void;
  onSubmit: () => void;
  submitLabel?: string;
  saving?: boolean;
  /** 既存資料の表紙（編集時） */
  existing?: { id: string; has_local_cover: number };
  footerExtra?: ReactNode;
  /** 図録・同人誌向けに表紙撮影を先頭に表示 */
  coverFirst?: boolean;
}

export function ItemForm({ value: d, onChange, onSubmit, submitLabel = '保存', saving, existing, footerExtra, coverFirst }: Props) {
  const settings = useSettings();
  const { data: facets } = useDbQuery(getFacets, []);
  const set = <K extends keyof ItemDraft>(k: K, v: ItemDraft[K]) => onChange({ ...d, [k]: v });
  const str = (k: keyof ItemDraft) => ({
    value: (d[k] as string | null) ?? '',
    onChange: (e: { target: { value: string } }) => set(k, (e.target.value || null) as never),
  });
  const num = (k: 'price' | 'list_price') => ({
    value: d[k] ?? '',
    inputMode: 'numeric' as const,
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value.normalize('NFKC').replace(/[^\d]/g, '');
      set(k, v === '' ? null : Number(v));
    },
  });

  const locations = useMemo(() => [...new Set([...settings.locations, ...(facets?.locations ?? [])])], [settings.locations, facets]);
  const t = d.material_type;
  const isSerial = t === 'journal' || t === 'offprint';
  const isEvent = t === 'catalog' || t === 'doujin';

  const coverSection = <CoverEditor d={d} onChange={onChange} existing={existing} />;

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
      {coverFirst && coverSection}

      <section>
        <h3 className="section-title">資料種別</h3>
        <div className="flex flex-wrap gap-1.5">
          {(Object.entries(MATERIAL_TYPES) as [MaterialType, string][]).map(([k, v]) => (
            <button
              type="button"
              key={k}
              onClick={() => set('material_type', k)}
              className={`rounded-full border px-3 py-1 text-sm ${t === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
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
            <input className="input text-base" required {...str('title')} placeholder={isSerial ? '例：化石 117' : isEvent ? '例：特別展〇〇 図録' : ''} />
          </Field>
          <Field label="サブタイトル・特集名">
            <input className="input" {...str('subtitle')} />
          </Field>
          <Field label="タイトルヨミ（五十音ソート用）">
            <input className="input" {...str('title_kana')} placeholder="カタカナ推奨" />
          </Field>
          <Field label="著者・編者" className="sm:col-span-2">
            <AuthorsEditor authors={d.authors} onChange={(a) => set('authors', a)} suggestions={facets?.authors ?? []} />
          </Field>
          <Field label={t === 'catalog' ? '発行者（博物館・美術館）' : t === 'doujin' ? 'サークル名' : t === 'journal' ? '発行者（学会・出版社）' : '出版者'}>
            <input className="input" list="dl-publishers" {...str('publisher')} />
          </Field>
          <Field label="出版日（YYYY / YYYY-MM / YYYY-MM-DD）">
            <input className="input" {...str('published_date')} placeholder="2025-03" />
          </Field>
          <Field label="版">
            <input className="input" {...str('edition')} placeholder="第2版" />
          </Field>
          <Field label="ページ数・判型">
            <input className="input" {...str('extent')} placeholder="240p ; 30cm" />
          </Field>
          <Field label="言語">
            <input className="input" {...str('language')} placeholder="ja" />
          </Field>
          <Field label="NDC（日本十進分類）">
            <input className="input" {...str('ndc')} placeholder="457" />
          </Field>
        </div>
      </section>

      <section>
        <h3 className="section-title">シリーズ・巻号・イベント</h3>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={isSerial ? '誌名（親誌名）' : 'シリーズ・叢書名'} className="sm:col-span-2">
            <input className="input" list="dl-series" {...str('series_title')} placeholder={isSerial ? '化石' : ''} />
          </Field>
          <Field label="巻">
            <input className="input" {...str('volume')} />
          </Field>
          <Field label="号">
            <input className="input" {...str('issue')} />
          </Field>
          <Field label="展覧会名・会期・即売会名など" className="sm:col-span-4">
            <input className="input" {...str('event_info')} placeholder={t === 'doujin' ? 'コミックマーケット107 2日目 東ヨ-00a' : t === 'catalog' ? '特別展「〇〇」2025年7月12日〜10月13日' : ''} />
          </Field>
        </div>
      </section>

      <section>
        <h3 className="section-title">識別子</h3>
        <IdentifiersEditor ids={d.identifiers} onChange={(v) => set('identifiers', v)} />
      </section>

      <section>
        <h3 className="section-title">入手情報</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="入手区分">
            <select className="input" value={d.acquisition_type ?? ''} onChange={(e) => set('acquisition_type', (e.target.value || null) as ItemDraft['acquisition_type'])}>
              <option value="">—</option>
              {Object.entries(ACQUISITION_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="入手日">
            <div className="flex gap-1">
              <input className="input" {...str('acquired_date')} placeholder="YYYY-MM-DD" />
              <button type="button" className="btn shrink-0 px-2 text-xs" onClick={() => set('acquired_date', todayIso())}>
                今日
              </button>
            </div>
          </Field>
          <Field label="入手先（書店・ショップ・寄贈元）">
            <input className="input" list="dl-from" {...str('acquired_from')} />
          </Field>
          <Field label="支払金額（寄贈は空欄または0）">
            <input className="input" {...num('price')} />
          </Field>
          <Field label="定価">
            <input className="input" {...num('list_price')} />
          </Field>
          <Field label="通貨">
            <input className="input" {...str('currency')} placeholder="JPY" />
          </Field>
        </div>
      </section>

      <section>
        <h3 className="section-title">所蔵・管理</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="状態">
            <select className="input" value={d.status} onChange={(e) => set('status', e.target.value as ItemDraft['status'])}>
              {Object.entries(STATUSES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="配架場所">
            <input className="input" list="dl-locations" {...str('location')} />
          </Field>
          <Field label="貸出先・貸出日メモ">
            <input className="input" {...str('lent_to')} disabled={d.status !== 'lent' && !d.lent_to} placeholder={d.status === 'lent' ? '山田さん 2025-05-01' : '状態が「貸出中」のとき入力'} />
          </Field>
          <Field label="タグ" className="sm:col-span-3">
            <TagsEditor tags={d.tags} onChange={(v) => set('tags', v)} suggestions={facets?.tags ?? []} />
          </Field>
          <Field label="メモ" className="sm:col-span-3">
            <textarea className="input min-h-20" {...str('notes')} />
          </Field>
        </div>
      </section>

      {!coverFirst && coverSection}

      <section>
        <h3 className="section-title">カスタム項目</h3>
        <CustomFieldsEditor json={d.custom_json} onChange={(v) => set('custom_json', v)} />
      </section>

      <datalist id="dl-locations">{locations.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="dl-publishers">{facets?.publishers.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="dl-series">{facets?.series.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="dl-from">{facets?.acquiredFrom.map((l) => <option key={l} value={l} />)}</datalist>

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
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

// ---------------------------------------------------------------- 表紙

function CoverEditor({ d, onChange, existing }: { d: ItemDraft; onChange: (d: ItemDraft) => void; existing?: Props['existing'] }) {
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
      toast(`表紙を圧縮しました：${formatBytes(f.size)} → ${formatBytes(blob.size)}（${blob.type.replace('image/', '')}）`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const hasLocal = d.coverBlob === undefined ? existing?.has_local_cover ?? 0 : d.coverBlob ? 1 : 0;
  const previewUrl = d.coverBlob instanceof Blob ? preview : d.coverBlob === null ? null : undefined;

  return (
    <section>
      <h3 className="section-title">表紙画像</h3>
      <div className="flex gap-4">
        <CoverImage
          itemId={existing?.id ?? 'new'}
          hasLocal={hasLocal}
          url={d.cover_url}
          title={d.title || '表紙'}
          materialType={d.material_type}
          previewUrl={previewUrl === null ? d.cover_url : previewUrl}
          className="w-28 shrink-0"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => cameraRef.current?.click()} disabled={busy}>
              <IconCamera width={16} height={16} /> 撮影
            </button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              画像を選択
            </button>
            {(hasLocal ? true : false) && (
              <button type="button" className="btn btn-danger" onClick={() => onChange({ ...d, coverBlob: null })}>
                <IconTrash width={16} height={16} /> 撮影画像を削除
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">長辺600px・WebP（品質0.75）に自動圧縮してDB内に保存します。{busy && ' 圧縮中…'}</p>
          <label className="block">
            <span className="label">外部書影URL（openBD / Google Books 等）</span>
            <input className="input text-xs" value={d.cover_url ?? ''} onChange={(e) => onChange({ ...d, cover_url: e.target.value || null })} placeholder="https://..." />
          </label>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 著者

function AuthorsEditor({ authors, onChange, suggestions }: { authors: ItemAuthor[]; onChange: (a: ItemAuthor[]) => void; suggestions: string[] }) {
  const update = (i: number, patch: Partial<ItemAuthor>) => onChange(authors.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="space-y-1.5">
      {authors.map((a, i) => (
        <div key={i} className="flex gap-1.5">
          <input className="input flex-[2]" list="dl-authors" value={a.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="氏名・団体名" />
          <input className="input flex-[2]" value={a.name_kana ?? ''} onChange={(e) => update(i, { name_kana: e.target.value || null })} placeholder="ヨミ" />
          <select className="input w-20 flex-none" value={a.role} onChange={(e) => update(i, { role: e.target.value })}>
            {[...new Set([...AUTHOR_ROLES, a.role])].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost px-2" onClick={() => onChange(authors.filter((_, j) => j !== i))} aria-label="削除">
            <IconX width={16} height={16} />
          </button>
        </div>
      ))}
      <button type="button" className="btn py-1 text-xs" onClick={() => onChange([...authors, { name: '', role: '著' }])}>
        <IconPlus width={14} height={14} /> 著者を追加
      </button>
      <datalist id="dl-authors">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
    </div>
  );
}

// ---------------------------------------------------------------- 識別子

function IdentifiersEditor({ ids, onChange }: { ids: Identifier[]; onChange: (v: Identifier[]) => void }) {
  const update = (i: number, patch: Partial<Identifier>) => onChange(ids.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="space-y-1.5">
      {ids.map((id, i) => (
        <div key={i} className="flex gap-1.5">
          <select className="input w-28 flex-none" value={id.id_type} onChange={(e) => update(i, { id_type: e.target.value })}>
            {[...new Set([...ID_TYPES, id.id_type])].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input
            className="input font-mono"
            value={id.id_value}
            onChange={(e) => update(i, { id_value: e.target.value })}
            onBlur={(e) => {
              if (id.id_type === 'ISBN') {
                const n = normalizeIsbn(e.target.value);
                if (n && n !== id.id_value) update(i, { id_value: n });
              }
            }}
          />
          <button type="button" className="btn btn-ghost px-2" onClick={() => onChange(ids.filter((_, j) => j !== i))} aria-label="削除">
            <IconX width={16} height={16} />
          </button>
        </div>
      ))}
      <button type="button" className="btn py-1 text-xs" onClick={() => onChange([...ids, { id_type: ids.length ? 'OTHER' : 'ISBN', id_value: '' }])}>
        <IconPlus width={14} height={14} /> 識別子を追加
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- タグ

export function TagsEditor({ tags, onChange, suggestions }: { tags: string[]; onChange: (v: string[]) => void; suggestions: string[] }) {
  const [input, setInput] = useState('');
  const add = (raw: string) => {
    const vs = raw.split(/[,、\s]+/).map((s) => s.trim()).filter(Boolean);
    if (vs.length) onChange([...new Set([...tags, ...vs])]);
    setInput('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5">
      {tags.map((t) => (
        <span key={t} className="chip bg-brand-50 text-brand-700">
          {t}
          <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`${t}を削除`}>
            <IconX width={12} height={12} />
          </button>
        </span>
      ))}
      <input
        className="min-w-24 flex-1 border-none bg-transparent text-sm outline-none"
        list="dl-tags"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add(input);
          } else if (e.key === 'Backspace' && !input && tags.length) {
            onChange(tags.slice(0, -1));
          }
        }}
        onBlur={() => input && add(input)}
        placeholder="タグを入力して Enter"
      />
      <datalist id="dl-tags">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
    </div>
  );
}

// ---------------------------------------------------------------- カスタム項目

function CustomFieldsEditor({ json, onChange }: { json: string; onChange: (v: string) => void }) {
  // 編集途中の空キーを保持するためローカル状態で管理
  const [rows, setRows] = useState<[string, string][]>(() => parseCustom(json));
  const lastJson = useRef(json);
  useEffect(() => {
    if (json !== lastJson.current) {
      setRows(parseCustom(json));
      lastJson.current = json;
    }
  }, [json]);
  const commit = (next: [string, string][]) => {
    setRows(next);
    const s = stringifyCustom(next);
    lastJson.current = s;
    onChange(s);
  };
  return (
    <div className="space-y-1.5">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex gap-1.5">
          <input className="input w-40 flex-none" value={k} placeholder="項目名" onChange={(e) => commit(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} />
          <input className="input" value={v} placeholder="値" onChange={(e) => commit(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
          <button type="button" className="btn btn-ghost px-2" onClick={() => commit(rows.filter((_, j) => j !== i))} aria-label="削除">
            <IconX width={16} height={16} />
          </button>
        </div>
      ))}
      <button type="button" className="btn py-1 text-xs" onClick={() => setRows([...rows, ['', '']])}>
        <IconPlus width={14} height={14} /> 項目を追加
      </button>
      <p className="text-xs text-slate-400">例：会場、半券の有無、会員番号、サイン本 など。JSONとして custom_json に保存されます。</p>
    </div>
  );
}
