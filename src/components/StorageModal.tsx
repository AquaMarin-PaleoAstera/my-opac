import { useEffect, useRef, useState, type ReactNode } from 'react';
import { countItems } from '../db/repo';
import { dbInfo, isDirty, onDirtyChange } from '../db/client';
import { useDbQuery, toast } from '../lib/hooks';
import {
  supportsFsAccess, canShareFiles, useFileState, openWithPicker, openFromFile, saveAsWithPicker, saveToCurrentHandle,
  reconnectHandle, forgetHandle, downloadDb, shareDb,
} from '../lib/fileAccess';
import { useSettings, updateSettings } from '../lib/settings';
import { setStorageModalOpen, useStorageModalOpen } from '../lib/ui';
import { formatBytes } from '../lib/image';
import { IconX } from './Icons';

export function fmtDateTime(t: number | null): string {
  if (!t) return '—';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 保存状態を示すバッジ兼「保存先設定」ボタン（ヘッダー用） */
export function StorageBadge({ className = '' }: { className?: string }) {
  const f = useFileState();
  const [dirty, setDirty] = useState(isDirty());
  useEffect(() => onDirtyChange(setDirty), []);

  let label: string;
  let tone: string;
  if (!f.name) {
    label = 'ブラウザ内保存（未連携）';
    tone = 'bg-slate-100 text-slate-700 border-slate-300';
  } else if (f.perm !== 'granted') {
    label = `要再接続: ${f.name}`;
    tone = 'bg-amber-100 text-amber-900 border-amber-300';
  } else if (dirty) {
    label = '未保存の変更あり';
    tone = 'bg-amber-100 text-amber-900 border-amber-300';
  } else {
    label = `連携中: ${f.name}`;
    tone = 'bg-emerald-50 text-emerald-800 border-emerald-300';
  }
  return (
    <button
      onClick={() => setStorageModalOpen(true)}
      title="データベースの保存先・バックアップ設定"
      className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${tone} ${className}`}
    >
      <span className="text-sm leading-none">{f.name ? '📄' : '💾'}</span>
      <span className="truncate">{label}</span>
      <span aria-hidden className="shrink-0 opacity-60">⚙</span>
    </button>
  );
}

async function run(fn: () => Promise<unknown>, ok?: string) {
  try {
    const r = await fn();
    if (r !== false && ok) toast(ok, 'success');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="rounded-md bg-slate-50 p-2">
      <div className="text-[10px] text-slate-500">{k}</div>
      <div className="text-sm font-semibold break-words text-slate-800">{v}</div>
    </div>
  );
}

export function StorageModal() {
  const open = useStorageModalOpen();
  if (!open) return null;
  return <StorageModalBody />;
}

function StorageModalBody() {
  const f = useFileState();
  const settings = useSettings();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dirty, setDirty] = useState(isDirty());
  useEffect(() => onDirtyChange(setDirty), []);
  const { data: info } = useDbQuery(dbInfo, []);
  const { data: count } = useDbQuery(countItems, []);
  const close = () => setStorageModalOpen(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const linked = !!f.name;
  const needReconnect = linked && f.perm !== 'granted';
  const canShare = canShareFiles();

  /** 外部ファイルで現在のブラウザ内データを置き換える前の確認 */
  const confirmReplace = () =>
    confirm(
      (dirty ? '⚠ 現在のブラウザ内データには、まだファイルへ保存していない変更があります。\n\n' : '') +
        '現在のブラウザ内データを、選択したファイルの内容で置き換えます。よろしいですか？\n（必要なら先に「現在のDBを保存」でバックアップしてください）',
    );

  const modeText = linked ? `外部 .sqlite ファイル連携中（${f.name}）＋ ブラウザ内保存` : 'ブラウザ内（OPFS / IndexedDB）のみ';

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="データベース保存先・バックアップ設定"
        className="sheet-safe max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center">
          <h2 className="text-base font-bold text-brand-700">データベース保存先・バックアップ設定</h2>
          <button className="btn btn-ghost ml-auto p-1.5" onClick={close} aria-label="閉じる">
            <IconX />
          </button>
        </div>

        {/* 1. 現在の保存状態 */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Row k="登録冊数" v={count === undefined ? '…' : `${count.toLocaleString()} 件`} />
          <Row k="DBサイズ（目安）" v={info ? formatBytes(info.sizeBytes) : '…'} />
          <Row k="最終ファイル保存" v={fmtDateTime(f.lastSaved)} />
          <Row k="最終変更（ブラウザ内に自動保存）" v={fmtDateTime(f.lastChange)} />
        </div>
        <div className="mb-4 rounded-md border border-slate-200 p-2.5 text-sm">
          <span className="text-xs text-slate-500">現在の保存モード：</span> <span className="font-semibold">{modeText}</span>
          {dirty && <div className="mt-1 text-xs text-amber-700">⚠ 最後のファイル保存以降に変更があります（ブラウザ内には保存済み）。</div>}
        </div>

        {supportsFsAccess ? (
          <section className="space-y-3">
            <h3 className="section-title">PC向け：.sqlite ファイルと連携</h3>
            <p className="text-xs text-slate-500">
              Google Drive / OneDrive / Dropbox の同期フォルダ内のファイルを選ぶと、上書き保存するだけで自動的にクラウドへ同期されます。
            </p>

            {needReconnect && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3">
                <div className="mb-2 text-sm text-amber-900">前回の保存先「{f.name}」への書き込み権限の再許可が必要です。</div>
                <button className="btn btn-primary" onClick={() => run(reconnectHandle, `${f.name} に再接続しました`)}>
                  前回の保存先（{f.name}）に再接続
                </button>
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              <button className="btn py-2.5" onClick={() => confirmReplace() && run(openWithPicker, 'ファイルを開き、連携しました')}>
                既存の .sqlite を開く（連携する）
              </button>
              <button className="btn py-2.5" onClick={() => run(saveAsWithPicker, '新しいファイルを作成し、連携しました')}>
                新しい .sqlite を作成して保存先にする
              </button>
            </div>

            {linked && (
              <div className="space-y-2 rounded-md border border-slate-200 p-3">
                <div className="text-sm font-semibold">📄 {f.name}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="btn btn-primary"
                    disabled={needReconnect}
                    onClick={() => run(saveToCurrentHandle, `${f.name} に上書き保存しました`)}
                  >
                    今すぐファイルへ上書き保存
                  </button>
                  <button className="btn btn-danger" onClick={() => confirm('ファイル連携を解除し、ブラウザ内保存のみに戻します。（ファイル自体は削除されません）') && forgetHandle()}>
                    ファイル連携を解除
                  </button>
                </div>
                <label className="flex cursor-pointer items-center gap-3 pt-1">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoSaveToFile}
                    disabled={needReconnect}
                    onClick={() => updateSettings({ autoSaveToFile: !settings.autoSaveToFile })}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${settings.autoSaveToFile ? 'bg-emerald-600' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition ${settings.autoSaveToFile ? 'translate-x-5' : ''}`} />
                  </button>
                  <span className="text-sm">
                    編集時に自動上書き保存する
                    <span className="block text-xs text-slate-500">変更の約1.5秒後に保存します（ファイルへの書き込みが許可されているとき）。</span>
                  </span>
                </label>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-3">
            <h3 className="section-title">スマホ・このブラウザ向け：ファイルで持ち運ぶ</h3>
            <p className="rounded-md bg-sky-50 p-2.5 text-xs text-sky-900">
              このブラウザは、特定のフォルダやファイルへの自動上書き保存ができません（ブラウザの仕様）。データはこの端末のブラウザ内に自動保存されています。
              端末間の移行やバックアップは、下のボタンで .sqlite ファイルを読み込み／書き出してください。
            </p>
            <button className="btn w-full py-3 text-base" onClick={() => confirmReplace() && inputRef.current?.click()}>
              📂 端末／クラウドから .sqlite を読み込む
            </button>
            <button
              className="btn btn-primary w-full py-3 text-base"
              onClick={() =>
                run(async () => {
                  const r = await shareDb();
                  if (r === 'shared') toast('共有しました', 'success');
                  else if (r === 'downloaded') toast('ダウンロードしました', 'success');
                  return r;
                })
              }
            >
              ⬆ 現在のDB（.sqlite）を保存・クラウドへ送る
            </button>
            <p className="text-xs text-slate-500">
              {canShare
                ? '共有シートから Google Drive や iCloud Drive などを選ぶと、そのまま保存できます。'
                : 'この端末は共有シートに非対応のため、通常のダウンロードで保存されます。'}
            </p>
          </section>
        )}

        <section className="mt-4 space-y-2 border-t border-slate-200 pt-3">
          <h3 className="text-xs font-bold text-slate-500">バックアップ（全ブラウザ共通）</h3>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => run(downloadDb, 'ダウンロードしました')}>
              .sqlite をダウンロード
            </button>
            {!supportsFsAccess ? null : (
              <button className="btn" onClick={() => confirmReplace() && inputRef.current?.click()}>
                ファイル選択で読み込む
              </button>
            )}
          </div>
        </section>

        <input
          ref={inputRef}
          type="file"
          accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3,application/x-sqlite3,application/octet-stream"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void run(() => openFromFile(file), `${file.name} を読み込みました`);
          }}
        />
      </div>
    </div>
  );
}
