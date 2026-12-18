import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { exportRowsFor, type ExportScope } from '../db/repo';
import { useDbQuery, toast } from '../lib/hooks';
import { downloadBlob } from '../lib/fileAccess';
import type { ItemFilter } from '../types';
import {
  FIELDS, GROUP_LABELS, PRESETS, orderedFields, hasPrivateFields, toShareRow, fileStamp, safeFileName, defaultListTitle,
  type FieldGroup, type FieldKey, type PresetId,
} from '../lib/share/fields';
import { exportCsvSelected, exportXlsx } from '../lib/share/tableExport';
import { renderShareImages, type ImageFormat, type ImageLayout, type ImagePage } from '../lib/share/canvasImage';
import { PrintSheet, type SheetLayout } from './PrintSheet';
import { IconX } from './Icons';

type ScopeKind = 'filter' | 'selected' | 'all';
type Tab = 'sheet' | 'pdf' | 'image';

interface Props {
  filter: ItemFilter;
  filteredCount: number;
  totalCount: number;
  selectedIds: string[];
  onClose: () => void;
}

const GROUPS: FieldGroup[] = ['bib', 'id', 'own', 'review', 'private'];

export function ShareModal({ filter, filteredCount, totalCount, selectedIds, onClose }: Props) {
  const [scope, setScope] = useState<ScopeKind>(selectedIds.length > 0 ? 'selected' : 'filter');
  const [preset, setPreset] = useState<PresetId | 'custom'>('public');
  const [keys, setKeys] = useState<Set<FieldKey>>(() => new Set(PRESETS[0].keys));
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<Tab>('sheet');

  // PDF / 印刷
  const [orient, setOrient] = useState<'portrait' | 'landscape'>('portrait');
  const [sheetLayout, setSheetLayout] = useState<SheetLayout>('table');
  const [printing, setPrinting] = useState(false);
  const [printTick, setPrintTick] = useState(0);

  // 画像
  const [imgLayout, setImgLayout] = useState<ImageLayout>('shelf');
  const [imgFormat, setImgFormat] = useState<ImageFormat>('png');
  const [imgWidth, setImgWidth] = useState(1200);
  const [pages, setPages] = useState<ImagePage[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !printing && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, printing]);

  const exportScope: ExportScope = useMemo(
    () => (scope === 'all' ? { kind: 'all' } : scope === 'selected' ? { kind: 'ids', ids: selectedIds } : { kind: 'filter', filter }),
    [scope, selectedIds, filter],
  );
  const scopeKey = JSON.stringify(exportScope);
  const { data: rawRows, loading } = useDbQuery(() => exportRowsFor(exportScope), [scopeKey]);
  const rows = useMemo(() => (rawRows ?? []).map(toShareRow), [rawRows]);
  const fields = useMemo(() => orderedFields(keys), [keys]);
  const meta = { title, note };

  // 設定が変わったら、生成済みの画像は古くなるので破棄
  useEffect(() => {
    setPages((old) => {
      old.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  }, [scopeKey, keys, imgLayout, imgFormat, imgWidth, title, note]);
  useEffect(() => () => pages.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPreset = (id: PresetId) => {
    setPreset(id);
    setKeys(new Set(PRESETS.find((p) => p.id === id)!.keys));
  };
  const toggleKey = (k: FieldKey) => {
    if (k === 'title') return;
    setPreset('custom');
    setKeys((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  };

  const guard = async (label: string, fn: () => Promise<void> | void) => {
    if (rows.length === 0) return toast('出力対象の資料がありません', 'error');
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  // ---- 印刷（ブラウザの印刷ダイアログ → PDFとして保存）
  const startPrint = () => {
    if (rows.length === 0) return toast('出力対象の資料がありません', 'error');
    setPrinting(true);
    setPrintTick((t) => t + 1);
  };
  useEffect(() => {
    if (printTick === 0) return;
    let cancelled = false;
    const style = document.createElement('style');
    style.textContent = `@page { size: A4 ${orient}; margin: 12mm; }`;
    document.head.appendChild(style);
    document.body.classList.add('printing-share');
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done, { once: true });
    (async () => {
      // 書影（ローカル保存分は非同期に読み込まれる）の読み込み完了を待つ。最大約5秒
      let prev = -1;
      for (let i = 0; i < 25 && !cancelled; i++) {
        await new Promise((r) => setTimeout(r, 200));
        const imgs = Array.from(document.getElementById('print-root')?.querySelectorAll('img') ?? []);
        if (i >= 1 && imgs.length === prev && imgs.every((im) => im.complete)) break;
        prev = imgs.length;
      }
      if (!cancelled) window.print();
    })();
    return () => {
      cancelled = true;
      style.remove();
      document.body.classList.remove('printing-share');
      window.removeEventListener('afterprint', done);
    };
  }, [printTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 画像
  const generate = () =>
    guard('image', async () => {
      const res = await renderShareImages(rows, { layout: imgLayout, format: imgFormat, width: imgWidth, scale: 2, title, note, fields }, (m) => setBusy(m));
      setPages(res.pages);
      toast(
        res.fallbackCount > 0
          ? `${res.pages.length} 枚の画像を生成しました（書影を取得できなかった ${res.fallbackCount} 冊は代替表紙で出力）`
          : `${res.pages.length} 枚の画像を生成しました`,
        'success',
      );
    });

  const imgName = (i: number) => `${safeFileName(title)}-${fileStamp()}${pages.length > 1 ? `-${i + 1}` : ''}.${imgFormat === 'jpeg' ? 'jpg' : 'png'}`;
  const canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  const shareImages = async () => {
    const files = pages.map((p, i) => new File([p.blob], imgName(i), { type: p.blob.type }));
    try {
      if (!navigator.canShare({ files })) return toast('この端末は画像ファイルの共有に対応していません。ダウンロードしてください', 'error');
      await navigator.share({ files, title: title || defaultListTitle() });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast((e as Error).message, 'error');
    }
  };

  const countText = (k: ScopeKind) => (k === 'filter' ? filteredCount : k === 'selected' ? selectedIds.length : totalCount);
  const privateWarn = hasPrivateFields(keys);

  const seg = (on: boolean) => `flex-1 px-3 py-1.5 text-xs ${on ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`;

  return (
    <>
      <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={onClose}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="共有・出力"
          className="flex max-h-[94dvh] w-full max-w-3xl flex-col rounded-t-xl bg-white shadow-xl sm:rounded-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center border-b border-slate-200 px-4 py-3">
            <h2 className="text-base font-bold text-brand-700">共有・出力</h2>
            <span className="ml-3 text-xs text-slate-500">{loading ? '読み込み中…' : `${rows.length} 冊を出力`}</span>
            <button className="btn btn-ghost ml-auto p-1.5" onClick={onClose} aria-label="閉じる">
              <IconX />
            </button>
          </div>

          <div className="sheet-safe space-y-5 overflow-y-auto px-4 pt-4">
            {/* 1. 対象 */}
            <section>
              <h3 className="section-title">1. 出力する資料</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ['filter', '現在の絞り込み結果'],
                    ['selected', 'チェックした資料のみ'],
                    ['all', 'すべての蔵書'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm ${scope === k ? 'border-brand-500 bg-brand-50' : 'border-slate-200'} ${k === 'selected' && selectedIds.length === 0 ? 'opacity-50' : ''}`}>
                    <input type="radio" name="scope" checked={scope === k} disabled={k === 'selected' && selectedIds.length === 0} onChange={() => setScope(k)} />
                    <span>
                      {label}
                      <span className="block text-xs text-slate-500">{countText(k)} 件{k === 'selected' && selectedIds.length === 0 ? '（一覧で「選択」から選べます）' : ''}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            {/* 2. 項目 */}
            <section>
              <h3 className="section-title">2. 出力する項目</h3>
              <div className="mb-2 grid gap-2 sm:grid-cols-3">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => applyPreset(p.id)}
                    className={`rounded-md border p-2 text-left ${preset === p.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50'}`}
                  >
                    <div className="text-sm font-semibold">{p.label}{p.id === 'public' && <span className="ml-1 text-[10px] font-normal text-emerald-700">（既定）</span>}</div>
                    <div className="text-[11px] leading-snug text-slate-500">{p.desc}</div>
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {GROUPS.map((g) => (
                  <div key={g} className={`rounded-md border p-2 ${g === 'private' ? 'border-amber-200 bg-amber-50/50' : 'border-slate-200'}`}>
                    <div className="mb-1 text-[11px] font-bold text-slate-500">{GROUP_LABELS[g]}</div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      {FIELDS.filter((f) => f.group === g).map((f) => (
                        <label key={f.key} className="flex items-center gap-1.5 text-sm">
                          <input type="checkbox" checked={keys.has(f.key) || f.key === 'title'} disabled={f.key === 'title'} onChange={() => toggleKey(f.key)} />
                          {f.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {privateWarn && <p className="mt-2 rounded bg-amber-100 p-2 text-xs text-amber-900">⚠ 購入金額・入手先・メモなどの個人情報を含みます。SNS等へ公開する前にご確認ください。</p>}
            </section>

            {/* 3. ヘッダー */}
            <section>
              <h3 className="section-title">3. リストのタイトル・注記（任意）</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`リストタイトル（未入力時：${defaultListTitle()}）`} />
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="作成者名・注記（例：○○研究室 / 2026年12月現在）" />
              </div>
            </section>

            {/* 4. 形式 */}
            <section>
              <h3 className="section-title">4. 出力形式</h3>
              <div className="mb-3 flex overflow-hidden rounded-md border border-slate-300">
                <button className={seg(tab === 'sheet')} onClick={() => setTab('sheet')}>Excel / CSV</button>
                <button className={seg(tab === 'pdf')} onClick={() => setTab('pdf')}>PDF（印刷）</button>
                <button className={seg(tab === 'image')} onClick={() => setTab('image')}>画像（SNS向け）</button>
              </div>

              {tab === 'sheet' && (
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-primary" disabled={!!busy || loading} onClick={() => guard('xlsx', () => exportXlsx(rows, fields, meta))}>
                    Excel（.xlsx）をダウンロード
                  </button>
                  <button className="btn" disabled={!!busy || loading} onClick={() => guard('csv', () => exportCsvSelected(rows, fields, meta))}>
                    CSV（UTF-8 BOM付き）
                  </button>
                  <p className="w-full text-xs text-slate-500">選択した項目だけが列になります。ヘッダー行は固定表示・列幅は自動設定です。</p>
                </div>
              )}

              {tab === 'pdf' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <div className="flex overflow-hidden rounded-md border border-slate-300">
                      <button className={seg(sheetLayout === 'table')} onClick={() => setSheetLayout('table')}>一覧表</button>
                      <button className={seg(sheetLayout === 'catalog')} onClick={() => setSheetLayout('catalog')}>書影付きカタログ</button>
                    </div>
                    <div className="flex overflow-hidden rounded-md border border-slate-300">
                      <button className={seg(orient === 'portrait')} onClick={() => setOrient('portrait')}>A4 縦</button>
                      <button className={seg(orient === 'landscape')} onClick={() => setOrient('landscape')}>A4 横</button>
                    </div>
                    <button className="btn btn-primary" disabled={loading || rows.length === 0} onClick={startPrint}>
                      🖨 印刷 / PDFとして保存
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">印刷ダイアログで「送信先：PDFに保存」を選ぶと、文字を選択・検索できるPDFになります（日本語フォントの同梱は不要です）。</p>
                  <div className="max-h-96 overflow-auto rounded-md border border-slate-200 bg-slate-100 p-3">
                    <div className={`mx-auto bg-white p-5 shadow ${orient === 'portrait' ? 'max-w-[210mm]' : 'max-w-[297mm]'}`}>
                      <PrintSheet rows={rows.slice(0, 40)} fields={fields} layout={sheetLayout} title={title} note={note} />
                      {rows.length > 40 && <p className="mt-2 text-center text-[10px] text-slate-400">プレビューは先頭40件までです（印刷・PDFには全 {rows.length} 件が含まれます）</p>}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'image' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <div className="flex overflow-hidden rounded-md border border-slate-300">
                      <button className={seg(imgLayout === 'shelf')} onClick={() => setImgLayout('shelf')}>本棚グリッド型</button>
                      <button className={seg(imgLayout === 'list')} onClick={() => setImgLayout('list')}>リストカード型</button>
                    </div>
                    <div className="flex overflow-hidden rounded-md border border-slate-300">
                      <button className={seg(imgFormat === 'png')} onClick={() => setImgFormat('png')}>PNG</button>
                      <button className={seg(imgFormat === 'jpeg')} onClick={() => setImgFormat('jpeg')}>JPEG</button>
                    </div>
                    <label className="flex items-center gap-1 text-xs text-slate-600">
                      幅
                      <select className="input w-auto py-1" value={imgWidth} onChange={(e) => setImgWidth(Number(e.target.value))}>
                        <option value={900}>900px</option>
                        <option value={1200}>1200px（推奨）</option>
                        <option value={1600}>1600px</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-xs text-slate-500">
                    {imgLayout === 'shelf' ? '書影＋タイトル＋著者のタイル表示。SNS向け。' : 'タイトル・著者・出版社・出版年・巻号の一覧カード。多冊数向け。'}
                    冊数が多いときは複数枚に自動分割します。書影が取得できない資料は、タイトル入りの代替表紙になります。
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-primary" disabled={!!busy || loading || rows.length === 0} onClick={generate}>
                      {busy && busy !== 'image' && busy !== 'xlsx' && busy !== 'csv' ? busy : '画像を生成'}
                    </button>
                    {pages.length > 0 && (
                      <>
                        <button
                          className="btn"
                          onClick={() => pages.forEach((p, i) => setTimeout(() => downloadBlob(p.blob, imgName(i)), i * 250))}
                        >
                          ダウンロード{pages.length > 1 ? `（${pages.length}枚）` : ''}
                        </button>
                        {canShare && (
                          <button className="btn" onClick={shareImages}>
                            共有（SNS等）
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {pages.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {pages.map((p, i) => (
                        <img key={p.url} src={p.url} alt={`共有画像 ${i + 1}`} className="w-full rounded border border-slate-200 shadow-sm" />
                      ))}
                    </div>
                  )}
                </div>
              )}
              {busy && <p className="mt-2 text-xs text-slate-500">処理中…</p>}
            </section>
          </div>
        </div>
      </div>

      {printing &&
        createPortal(
          <div id="print-root">
            <PrintSheet rows={rows} fields={fields} layout={sheetLayout} title={title} note={note} />
          </div>,
          document.body,
        )}
    </>
  );
}
