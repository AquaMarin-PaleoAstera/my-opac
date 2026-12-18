import { useEffect, useRef, useState, type ReactNode } from 'react';
import { countItems } from '../db/repo';
import { countReadingLogs } from '../db/readingRepo';
import { dbInfo, isDirty, onDirtyChange } from '../db/client';
import { useDbQuery, toast } from '../lib/hooks';
import {
  supportsFsAccess, canShareFiles, useFileState, openWithPicker, openFromFile, saveAsWithPicker, saveToCurrentHandle,
  reconnectHandle, forgetHandle, downloadDb, shareDb,
} from '../lib/fileAccess';
import {
  useDriveState, googleClientId, preloadGoogle, connectDrive, reloginDrive, syncNow, resolveWith, disconnectDrive,
  setDriveAutoSync, type DriveState,
} from '../lib/gdrive';
import { useSettings, updateSettings } from '../lib/settings';
import { setStorageModalOpen, useStorageModalOpen } from '../lib/ui';
import { formatBytes } from '../lib/image';
import { navigate } from '../lib/router';
import { IconX } from './Icons';

export function fmtDateTime(t: number | string | null): string {
  if (!t) return '—';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** ファイル形式の表記（.sqlite を知らない人にも伝わるように） */
export const DB_FILE_LABEL = 'データベースファイル（.sqlite形式）';

// ---------------------------------------------------------------- ヘッダーのバッジ

function driveBadge(d: DriveState): { label: string; tone: 'ok' | 'warn' | 'plain' } {
  switch (d.status) {
    case 'idle':
      return { label: 'Googleドライブと同期済み', tone: 'ok' };
    case 'pending':
    case 'syncing':
      return { label: 'Googleドライブと同期中…', tone: 'plain' };
    case 'needAuth':
      return { label: 'Googleに再ログインが必要', tone: 'warn' };
    case 'conflict':
    case 'choose':
      return { label: '同期：どちらを残すか確認してください', tone: 'warn' };
    default:
      return { label: 'Googleドライブと同期できません', tone: 'warn' };
  }
}

const TONES = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  warn: 'bg-amber-100 text-amber-900 border-amber-300',
  plain: 'bg-slate-100 text-slate-700 border-slate-300',
};

/** 保存状態を示すバッジ兼「保存とバックアップ」ボタン（ヘッダー用） */
export function StorageBadge({ className = '' }: { className?: string }) {
  const f = useFileState();
  const drive = useDriveState();
  const [dirty, setDirty] = useState(isDirty());
  useEffect(() => onDirtyChange(setDirty), []);

  let icon = '💾';
  let label: string;
  let tone: keyof typeof TONES;
  if (drive.enabled) {
    icon = '☁️';
    ({ label, tone } = driveBadge(drive));
  } else if (!f.name) {
    label = 'この端末に保存中';
    tone = 'plain';
  } else if (f.perm !== 'granted') {
    icon = '📄';
    label = 'ファイルへの保存を再開してください';
    tone = 'warn';
  } else if (dirty) {
    icon = '📄';
    label = 'ファイルに未保存の変更あり';
    tone = 'warn';
  } else {
    icon = '📄';
    label = `ファイルに保存済み：${f.name}`;
    tone = 'ok';
  }
  return (
    <button
      onClick={() => setStorageModalOpen(true)}
      title="データの保存とバックアップ"
      className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${TONES[tone]} ${className}`}
    >
      <span className="text-sm leading-none">{icon}</span>
      <span className="truncate">{label}</span>
      <span aria-hidden className="shrink-0 opacity-60">⚙</span>
    </button>
  );
}

// ---------------------------------------------------------------- 共通部品

async function run(fn: () => Promise<unknown>, ok?: string) {
  try {
    const r = await fn();
    if (r !== false && ok) toast(ok, 'success');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}

function Stat({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="rounded-md bg-slate-50 p-2">
      <div className="text-[10px] text-slate-500">{k}</div>
      <div className="text-sm font-semibold break-words text-slate-800">{v}</div>
    </div>
  );
}

function Switch({ on, onChange, disabled, children }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${on ? 'bg-emerald-600' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition ${on ? 'translate-x-5' : ''}`} />
      </button>
      <span className="text-sm">{children}</span>
    </label>
  );
}

/** ボタン＋その下の説明文 */
function BigButton({ onClick, primary, disabled, title, desc }: { onClick: () => void; primary?: boolean; disabled?: boolean; title: ReactNode; desc: ReactNode }) {
  return (
    <button
      className={`btn h-auto w-full flex-col items-start gap-0.5 py-2.5 text-left ${primary ? 'btn-primary' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="text-sm font-bold">{title}</span>
      <span className={`text-[11px] font-normal ${primary ? 'text-white/85' : 'text-slate-500'}`}>{desc}</span>
    </button>
  );
}

// ---------------------------------------------------------------- モーダル本体

export function StorageModal() {
  const open = useStorageModalOpen();
  if (!open) return null;
  return <StorageModalBody />;
}

function StorageModalBody() {
  const f = useFileState();
  const drive = useDriveState();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dirty, setDirty] = useState(isDirty());
  useEffect(() => onDirtyChange(setDirty), []);
  const { data: info } = useDbQuery(dbInfo, []);
  const { data: count } = useDbQuery(countItems, []);
  const { data: logCount } = useDbQuery(countReadingLogs, []);
  const close = () => setStorageModalOpen(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    // Googleログインのポップアップがブロックされないよう、ボタンを押す前に読み込んでおく
    if (googleClientId()) void preloadGoogle().catch(() => {});
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const linked = !!f.name;

  /** 読み込みで今のデータを置き換える前の確認 */
  const confirmReplace = () =>
    confirm(
      '今この端末にあるデータを、選んだファイルの内容に置き換えます。\n今のデータは消えるので、必要なら先に「ファイルに書き出す」で保存しておいてください。' +
        (dirty && linked ? '\n\n⚠ まだファイルに保存していない変更があります。' : '') +
        (drive.enabled ? '\n\n※ Googleドライブと同期中のため、読み込んだ内容はドライブにも保存されます。' : '') +
        '\n\n続けますか？',
    );

  let headline: string;
  if (drive.enabled) headline = '✅ この端末に保存し、Googleドライブとも同期しています';
  else if (linked) headline = `✅ この端末に保存し、ファイル「${f.name}」にも保存しています`;
  else headline = 'データはこの端末の中に自動で保存されています';

  const lastBackup = drive.enabled ? drive.syncedAt : f.lastSaved;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="データの保存とバックアップ"
        className="sheet-safe max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center">
          <h2 className="text-base font-bold text-brand-700">データの保存とバックアップ</h2>
          <button className="btn btn-ghost ml-auto p-1.5" onClick={close} aria-label="閉じる">
            <IconX />
          </button>
        </div>

        {/* 現在の状態 */}
        <div className="mb-4 space-y-2 rounded-lg border border-slate-200 p-3">
          <div className="text-sm font-semibold text-slate-800">{headline}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat k="蔵書 ／ 読書記録" v={count === undefined || logCount === undefined ? '…' : `${count.toLocaleString()}冊 ／ ${logCount.toLocaleString()}件`} />
            <Stat k="データの大きさ" v={info ? formatBytes(info.sizeBytes) : '…'} />
            <Stat k="最後に編集" v={fmtDateTime(f.lastChange)} />
            <Stat k={drive.enabled ? '最後に同期' : '最後にファイル保存'} v={fmtDateTime(lastBackup)} />
          </div>
          {!drive.enabled && !linked && (
            <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">
              端末の故障や機種変更、ブラウザのデータ削除をすると、データも消えてしまいます。
              下の「Googleドライブと同期」か「ファイルに保存」のどちらかで、バックアップしておくと安心です。
            </p>
          )}
        </div>

        <DriveSection drive={drive} />

        {/* データベースファイル */}
        <section className="mt-5 space-y-3">
          <h3 className="section-title">📄 ファイルに保存する</h3>
          <p className="text-xs leading-relaxed text-slate-600">
            本の情報や表紙画像など、すべてのデータを1つの<b>{DB_FILE_LABEL}</b>にまとめて保存します。
            バックアップや、別の端末へのデータの引っ越しに使えます。
          </p>

          {supportsFsAccess ? (
            <PcFileSection dirty={dirty} confirmReplace={confirmReplace} />
          ) : (
            <>
              <p className="rounded-md bg-sky-50 p-2.5 text-xs leading-relaxed text-sky-900">
                スマホやこのブラウザでは、ファイルへ自動で上書き保存することができません（ブラウザの仕様です）。
                編集した内容はこの端末の中に自動保存されているので、ふだんは何もしなくて大丈夫です。
                バックアップしたいときや、別の端末へ移したいときだけ、下のボタンを使ってください。
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <BigButton
                  primary
                  title="⬆ ファイルに書き出す"
                  desc={canShareFiles() ? '共有メニューから「ファイルに保存」やクラウドを選べます' : 'ダウンロードフォルダに保存されます'}
                  onClick={() =>
                    run(async () => {
                      const r = await shareDb();
                      if (r === 'shared') toast('書き出しました', 'success');
                      else if (r === 'downloaded') toast('ダウンロードしました', 'success');
                      return r;
                    })
                  }
                />
                <BigButton
                  title="📂 ファイルから読み込む"
                  desc="書き出しておいたファイルのデータに切り替えます"
                  onClick={() => confirmReplace() && inputRef.current?.click()}
                />
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                💡 iPhoneでは、Googleドライブよりも「iCloud Drive」に保存したほうが、ファイルアプリから確実に読み込めます。
                スマホとPCの両方で使うなら、上の「Googleドライブと同期」がいちばん手間がかかりません。
              </p>
            </>
          )}

          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <button className="btn text-xs" onClick={() => run(downloadDb, 'ダウンロードしました')}>
              ダウンロードとして保存
            </button>
            {supportsFsAccess && (
              <button className="btn text-xs" onClick={() => confirmReplace() && inputRef.current?.click()}>
                ファイルを選んで読み込む（保存先にはしない）
              </button>
            )}
          </div>
        </section>

        <div className="mt-5 border-t border-slate-200 pt-3 text-center">
          <button
            className="text-sm text-brand-600 underline underline-offset-2"
            onClick={() => {
              close();
              navigate('/help?s=storage');
            }}
          >
            📖 保存方法の選び方・くわしい説明を見る
          </button>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3,application/x-sqlite3,application/octet-stream"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void run(() => openFromFile(file), `「${file.name}」を読み込みました`);
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Googleドライブ

function DriveSection({ drive }: { drive: DriveState }) {
  const settings = useSettings();
  const clientId = googleClientId();

  if (!drive.enabled) {
    return (
      <section className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
        <h3 className="section-title">☁️ Googleドライブと同期する</h3>
        <p className="text-xs leading-relaxed text-slate-600">
          スマホとPCなど、<b>複数の端末で同じデータを使いたい人</b>向けです。Googleアカウントでログインすると、
          編集するたびに自分のGoogleドライブへ自動で保存され、ほかの端末でも最新のデータを開けます。
        </p>
        <button
          className="btn btn-primary w-full gap-2 py-2.5 text-sm"
          disabled={!clientId}
          // ポップアップがブロックされないよう、クリック直後に（awaitを挟まず）呼ぶ
          onClick={() => void run(connectDrive)}
        >
          <GoogleG /> Googleログインで連携
        </button>
        {clientId ? (
          <p className="text-[11px] leading-relaxed text-slate-500">
            🔒 このアプリが読み書きできるのは、このアプリが作ったファイルだけです。ドライブ内のほかのファイルは見えません。
            データは開発者のサーバーを通らず、あなたのGoogleドライブに直接保存されます。
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed text-amber-800">
            このアプリの公開者がGoogleドライブ連携の設定（GoogleのクライアントID）をしていないため、現在は使えません。
            設定方法は「使い方」ページの「公開者向け：Googleドライブ連携の準備」にあります。
          </p>
        )}
      </section>
    );
  }

  const busy = drive.status === 'syncing';
  return (
    <section className="space-y-3 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
      <h3 className="section-title">☁️ Googleドライブと同期中</h3>

      <div className="grid grid-cols-2 gap-2">
        <Stat k="ドライブ上のファイル" v={drive.fileName ?? '（作成前）'} />
        <Stat k="最後に同期" v={fmtDateTime(drive.syncedAt)} />
      </div>

      {drive.status === 'needAuth' && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm text-amber-900">
            Googleへのログインの有効期限（約1時間）が切れました。編集した内容はこの端末に保存されています。
            下のボタンでログインし直すと、続きを同期します。
          </p>
          <button className="btn btn-primary gap-2" onClick={() => void run(reloginDrive)}>
            <GoogleG /> Googleにログインし直して同期
          </button>
        </div>
      )}

      {(drive.status === 'conflict' || drive.status === 'choose') && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm leading-relaxed text-amber-900">
            {drive.status === 'choose'
              ? 'この端末とGoogleドライブの両方に、すでにデータがあります。どちらを使いますか？'
              : 'この端末とGoogleドライブ（ほかの端末）の両方で、同期の前に編集されていました。どちらを残しますか？'}
            <span className="mt-1 block text-xs">
              ドライブ側の最終更新：{fmtDateTime(drive.remoteModified)}。選ばなかったほうの変更は失われます。
              迷ったら、先に下の「ファイルに書き出す」でこの端末のデータを保存しておくと安心です。
            </span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <BigButton primary title="Googleドライブのデータを使う" desc="この端末のデータをドライブの内容に置き換えます" onClick={() => void run(() => resolveWith('drive'))} />
            <BigButton title="この端末のデータを使う" desc="ドライブの内容をこの端末のデータで上書きします" onClick={() => void run(() => resolveWith('device'))} />
          </div>
        </div>
      )}

      {drive.status === 'error' && drive.error && <p className="rounded-md bg-red-50 p-2 text-xs text-red-800">⚠ {drive.error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => syncNow({ interactive: true }))}>
          {busy ? '同期中…' : '今すぐ同期'}
        </button>
        <button
          className="btn btn-danger"
          onClick={() =>
            confirm('Googleドライブとの同期をやめます。\nこの端末のデータと、ドライブ上のファイルはどちらも消えずに残ります。\n\n続けますか？') && disconnectDrive()
          }
        >
          連携を解除
        </button>
      </div>
      <Switch on={settings.driveAutoSync} onChange={setDriveAutoSync}>
        編集したら自動で同期する
        <span className="block text-xs text-slate-500">オフにすると「今すぐ同期」を押したときだけ同期します。</span>
      </Switch>
      <p className="text-[11px] leading-relaxed text-slate-500">
        アプリを開いたときや画面に戻ったときに、ほかの端末での変更を自動で読み込みます。
        Googleへのログインは約1時間で切れるため、そのあとはボタンを1回押してログインし直してください。
      </p>
    </section>
  );
}

function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden className="shrink-0 rounded-full bg-white p-[1px]">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-2.9-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

// ---------------------------------------------------------------- PC：ファイルを保存先にする

function PcFileSection({ dirty, confirmReplace }: { dirty: boolean; confirmReplace: () => boolean }) {
  const f = useFileState();
  const settings = useSettings();
  const linked = !!f.name;
  const needReconnect = linked && f.perm !== 'granted';

  return (
    <>
      {needReconnect && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm text-amber-900">
            前回使っていたファイル「{f.name}」への保存を再開するには、許可が必要です。
            <span className="block text-xs">ブラウザの安全のしくみで、アプリを開き直すたびに一度だけ確認されます。</span>
          </p>
          <button className="btn btn-primary" onClick={() => run(reconnectHandle, `「${f.name}」への保存を再開しました`)}>
            「{f.name}」への保存を再開する
          </button>
        </div>
      )}

      {linked ? (
        <div className="space-y-3 rounded-md border border-slate-200 p-3">
          <div className="text-sm">
            <span className="text-xs text-slate-500">保存先のファイル：</span>
            <span className="font-semibold">📄 {f.name}</span>
            {dirty && <span className="ml-2 text-xs text-amber-700">（まだ保存していない変更があります）</span>}
          </div>
          <Switch on={settings.autoSaveToFile} disabled={needReconnect} onChange={(v) => updateSettings({ autoSaveToFile: v })}>
            編集したら自動で上書き保存する
            <span className="block text-xs text-slate-500">編集の約1.5秒後に、このファイルへ保存します。</span>
          </Switch>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={needReconnect} onClick={() => run(saveToCurrentHandle, `「${f.name}」に保存しました`)}>
              今すぐ上書き保存
            </button>
            <button className="btn" onClick={() => run(saveAsWithPicker, '新しいファイルに保存しました')}>
              別のファイルに保存先を変える
            </button>
            <button
              className="btn btn-danger"
              onClick={() => confirm('このファイルへの保存をやめます。\nファイル自体は消えずに残ります。\n\n続けますか？') && forgetHandle()}
            >
              ファイルへの保存をやめる
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <BigButton
            primary
            title="💾 保存用のファイルを新しく作る"
            desc="場所と名前を選ぶと、以後そのファイルに保存します"
            onClick={() => run(saveAsWithPicker, 'ファイルを作成し、保存しました')}
          />
          <BigButton
            title="📂 保存しておいたファイルを開く"
            desc="そのファイルのデータに切り替え、以後そこへ保存します"
            onClick={() => confirmReplace() && run(openWithPicker, 'ファイルを開きました。以後このファイルに保存します')}
          />
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-slate-500">
        💡 OneDrive・Dropbox・Googleドライブ（パソコン版）などの同期フォルダの中にファイルを作ると、保存するだけで自動的にクラウドにも保存されます。
      </p>
    </>
  );
}
