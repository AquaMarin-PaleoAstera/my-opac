import { useState, type ReactNode } from 'react';
import { findDuplicates, getStats, deleteAllItems, countItems } from '../db/repo';
import { countReadingLogs } from '../db/readingRepo';
import { exportReadingCsv, exportReadingJson, exportReadingXlsx } from '../lib/readingExport';
import { dbInfo, resetDb, type InitResult } from '../db/client';
import { useDbQuery, toast } from '../lib/hooks';
import { supportsFsAccess, useFileState, forgetHandle } from '../lib/fileAccess';
import { useDriveState, getDriveState } from '../lib/gdrive';
import { fmtDateTime } from '../components/StorageModal';
import { exportCsv, exportJson, exportXlsx } from '../lib/export';
import { ImportModal } from '../components/ImportModal';
import type { ImportKind } from '../lib/importer';
import { useSettings, updateSettings } from '../lib/settings';
import { insertSampleData } from '../db/sample';
import { formatBytes } from '../lib/image';
import { MATERIAL_TYPES, STATUSES, type ItemStatus, type MaterialType } from '../types';
import { volIssue, yen } from '../lib/format';
import { setAboutModalOpen, setStorageModalOpen } from '../lib/ui';
import { APP_SUFFIX, APP_VERSION, DEFAULT_OPAC_PREFIX, formatAppName } from '../lib/appName';

export function DataPage({ init }: { init: InitResult }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-bold text-brand-700">データ管理・統計・設定</h1>
        <button className="btn ml-auto text-xs" onClick={() => setAboutModalOpen(true)}>
          ⓘ このアプリについて・プライバシー <span className="text-slate-400">v{APP_VERSION}</span>
        </button>
      </div>
      <FileSection init={init} />
      <StatsSection />
      <ReadingExportSection />
      <DuplicateSection />
      <AppNameSection />
      <SettingsSection />
      <DangerSection />
    </div>
  );
}

function Card({ title, children, desc }: { title: string; children: ReactNode; desc?: ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="section-title">{title}</h2>
      {desc && <p className="mb-3 text-xs text-slate-500">{desc}</p>}
      {children}
    </section>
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

// ---------------------------------------------------------------- ファイル操作

function FileSection({ init }: { init: InitResult }) {
  const [importing, setImporting] = useState<ImportKind | null>(null);
  const f = useFileState();
  const drive = useDriveState();
  const { data: info } = useDbQuery(dbInfo, []);
  const { data: counts } = useDbQuery(async () => ({ items: await countItems(), logs: await countReadingLogs() }), []);

  const where = drive.enabled
    ? `この端末 ＋ Googleドライブ（${drive.fileName ?? '準備中'}）`
    : f.name
      ? `この端末 ＋ ファイル「${f.name}」`
      : 'この端末の中だけ（バックアップなし）';

  return (
    <Card
      title="データの保存とバックアップ"
      desc="編集した内容は、この端末の中に自動で保存されます。端末の故障や機種変更に備えて、Googleドライブとの同期かファイルへの保存でバックアップしておくと安心です。"
    >
      <div className="mb-3 space-y-1 rounded-md bg-slate-50 p-3 text-sm">
        <div>
          <span className="text-xs text-slate-500">保存先：</span>
          <span className="font-semibold">{where}</span>
        </div>
        <div>
          <span className="text-xs text-slate-500">登録件数：</span>
          <span className="font-semibold">
            蔵書 {counts ? counts.items.toLocaleString() : '…'} 冊 ／ 読書記録 {counts ? counts.logs.toLocaleString() : '…'} 件
          </span>
        </div>
        <div className="text-xs text-slate-500">
          データの大きさ {info ? formatBytes(info.sizeBytes) : '…'} ／ 最後に{drive.enabled ? '同期' : 'ファイル保存'}{' '}
          {fmtDateTime(drive.enabled ? drive.syncedAt : f.lastSaved)}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={() => setStorageModalOpen(true)}>
          💾 保存・バックアップの設定を開く
        </button>
        <a className="btn" href="#/help?s=storage">
          📖 保存方法の選び方
        </a>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <div className="mb-2 text-xs font-bold text-slate-500">蔵書を Excel・CSV でやり取りする</div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => run(exportXlsx)}>
            Excel（.xlsx）で書き出す
          </button>
          <button className="btn" onClick={() => run(exportCsv)}>
            CSV で書き出す
          </button>
          <button className="btn" onClick={() => run(exportJson)}>
            JSON で書き出す
          </button>
          <button className="btn btn-primary" onClick={() => setImporting('items')}>
            📥 CSV・Excel から取り込む
          </button>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          ※ 書き出した Excel・CSV は、表計算ソフトで編集してから取り込み直せます。自分で作った一覧表や、ほかのアプリから書き出した表も読み込めます。
          撮影した表紙画像は含まれないため、まるごとのバックアップには「保存・バックアップの設定」を使ってください。読書記録は下の「読書記録の書き出し・取り込み」から。
        </p>
      </div>
      {importing && <ImportModal kind={importing} onClose={() => setImporting(null)} />}

      <details className="mt-3 text-[11px] text-slate-400">
        <summary className="cursor-pointer">技術情報</summary>
        SQLite {init.sqliteVersion} ／ 端末内の保存方式：{init.mode === 'opfs-sahpool' ? 'OPFS（opfs-sahpool）' : 'IndexedDB'} ／ ファイル直接保存
        {supportsFsAccess ? '対応' : '非対応'}
      </details>
    </Card>
  );
}

// ---------------------------------------------------------------- 統計

function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <div className="w-20 shrink-0 truncate text-slate-600">{label}</div>
      <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
        <div className="h-full rounded bg-brand-500" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} />
      </div>
      <div className="w-24 shrink-0 text-right text-slate-700 tabular-nums">{text}</div>
    </div>
  );
}

function StatsSection() {
  const [year, setYear] = useState<string>('');
  const { data: s } = useDbQuery(() => getStats(year || undefined), [year]);
  if (!s) return null;
  const maxType = Math.max(...s.byType.map((x) => x.n), 0);
  const maxYear = Math.max(...s.byYear.map((x) => x.total), 0);
  const maxMonth = Math.max(...s.byMonth.map((x) => x.total), 0);
  return (
    <Card title="統計ダッシュボード">
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        <Stat label="登録資料" value={`${s.total.toLocaleString()} 件`} />
        <Stat label="支払総額" value={yen(s.totalSpent)} />
        <Stat label="撮影表紙" value={`${s.coverCount} 件`} />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-1.5">
          <h3 className="mb-1 text-xs font-bold text-slate-500">種別ごとの冊数（ほしい物を除く）</h3>
          {s.byType.map((x) => (
            <Bar key={x.material_type} label={MATERIAL_TYPES[x.material_type as MaterialType] ?? x.material_type} value={x.n} max={maxType} text={`${x.n} 冊`} />
          ))}
          <div className="flex flex-wrap gap-1.5 pt-2">
            {s.byStatus.map((x) => (
              <span key={x.status} className="chip">
                {STATUSES[x.status as ItemStatus] ?? x.status}: {x.n}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <h3 className="mb-1 text-xs font-bold text-slate-500">年別の購入金額（入手日基準）</h3>
          {s.byYear.length === 0 && <p className="text-xs text-slate-400">入手日が登録された資料がありません。</p>}
          {s.byYear.map((x) => (
            <button key={x.y} className={`block w-full rounded ${year === x.y ? 'ring-2 ring-brand-500' : ''}`} onClick={() => setYear(year === x.y ? '' : x.y)}>
              <Bar label={`${x.y}年`} value={x.total} max={maxYear} text={`${yen(x.total)}（${x.n}）`} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6 space-y-1.5">
        <h3 className="mb-1 text-xs font-bold text-slate-500">月別の購入金額 {year ? `（${year}年）` : '（全期間・年をクリックで絞り込み）'}</h3>
        {s.byMonth.slice(-24).map((x) => (
          <Bar key={x.ym} label={x.ym} value={x.total} max={maxMonth} text={`${yen(x.total)}（${x.n}）`} />
        ))}
      </div>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-50 p-2">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="text-base font-bold text-brand-700 sm:text-lg">{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------- 読書記録の書き出し

function ReadingExportSection() {
  const { data: n } = useDbQuery(countReadingLogs, []);
  const [importing, setImporting] = useState(false);
  return (
    <Card
      title="読書記録の書き出し・取り込み"
      desc={<>借りて読んだ本の記録（{n === undefined ? '…' : n.toLocaleString()} 件）を、蔵書とは別のファイルに書き出したり、Excel・CSV から取り込んだりできます。読書記録はデータベースファイル（.sqlite形式）・Googleドライブ同期には蔵書と一緒に含まれます。</>}
    >
      {importing && <ImportModal kind="reading" onClose={() => setImporting(false)} />}
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={!n} onClick={() => run(exportReadingXlsx)}>
          Excel（.xlsx）
        </button>
        <button className="btn" disabled={!n} onClick={() => run(exportReadingCsv)}>
          CSV
        </button>
        <button className="btn" disabled={!n} onClick={() => run(exportReadingJson)}>
          JSON
        </button>
        <button className="btn btn-primary" onClick={() => setImporting(true)}>
          📥 CSV・Excel から取り込む
        </button>
        <a className="btn btn-ghost text-xs" href="#/reading">
          読書記録を開く →
        </a>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 重複チェック

function DuplicateSection() {
  const [checked, setChecked] = useState(false);
  const { data } = useDbQuery(() => (checked ? findDuplicates() : Promise.resolve(null)), [checked]);
  return (
    <Card title="重複チェック（ISBN・NCID）">
      {!checked ? (
        <button className="btn" onClick={() => setChecked(true)}>
          重複をチェック
        </button>
      ) : !data ? (
        <p className="text-sm text-slate-500">確認中…</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-emerald-700">✓ 重複している ISBN / NCID はありません。</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {data.map((g) => (
            <li key={g.id_type + g.id_value} className="rounded border border-amber-200 bg-amber-50 p-2">
              <div className="font-mono text-xs text-amber-800">
                {g.id_type} {g.id_value}（{g.items.length} 件）
              </div>
              <ul className="mt-1 list-inside list-disc">
                {g.items.map((it) => (
                  <li key={it.id}>
                    <a className="text-brand-600 hover:underline" href={`#/item/${it.id}`}>
                      {it.title} {volIssue(it)}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- アプリ名

function AppNameSection() {
  const s = useSettings();
  const preview = formatAppName(s);
  return (
    <Card title="アプリ名カスタマイズ" desc="ヘッダー・ブラウザのタブ名・共有／出力（PDF・画像・Excel）の既定タイトルとクレジットに使われます。">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block">
            <span className="label">「-{APP_SUFFIX}」の前に付ける名前</span>
            <div className="flex items-center gap-1.5">
              <input
                className="input"
                value={s.appNamePrefix}
                maxLength={24}
                disabled={s.appNameUseCustom}
                onChange={(e) => updateSettings({ appNamePrefix: e.target.value })}
                placeholder="例：My、Paleo、研究室"
              />
              <span className="shrink-0 text-sm font-semibold text-slate-500">-{APP_SUFFIX}</span>
            </div>
            <span className="mt-1 block text-xs text-slate-400">空欄にすると「{APP_SUFFIX}」だけになります。</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.appNameUseCustom} onChange={(e) => updateSettings({ appNameUseCustom: e.target.checked })} />
            名称を全文で自由に入力する
          </label>
          {s.appNameUseCustom && (
            <input
              className="input"
              value={s.appNameCustom}
              maxLength={40}
              onChange={(e) => updateSettings({ appNameCustom: e.target.value })}
              placeholder="例：古生物ライブラリ"
              autoFocus
            />
          )}
          <button
            className="btn btn-ghost px-0 text-xs text-brand-600"
            onClick={() => updateSettings({ appNamePrefix: DEFAULT_OPAC_PREFIX, appNameUseCustom: false, appNameCustom: '' })}
          >
            既定（{DEFAULT_OPAC_PREFIX}-{APP_SUFFIX}）に戻す
          </button>
        </div>
        <div className="space-y-2">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-[10px] text-slate-500">現在のアプリ名</div>
            <div className="text-xl font-bold break-words text-brand-700">{preview}</div>
          </div>
          <p className="rounded-md bg-sky-50 p-2.5 text-xs text-sky-900">
            📱 スマホのホーム画面アイコン名は、ホーム画面に追加する際の入力画面で自由に変更できます。
          </p>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 設定

function SettingsSection() {
  const s = useSettings();
  const [locText, setLocText] = useState(s.locations.join('\n'));
  return (
    <Card title="設定" desc="ここの設定はこの端末のブラウザにだけ保存されます（データベースファイルやGoogleドライブには含まれません）。">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className="label">配架場所プリセット（1行に1つ）</span>
          <textarea
            className="input min-h-28"
            value={locText}
            onChange={(e) => setLocText(e.target.value)}
            onBlur={() => updateSettings({ locations: locText.split('\n').map((x) => x.trim()).filter(Boolean) })}
          />
        </label>
        <div className="space-y-3">
          <label className="block">
            <span className="label">APIプロキシURL（Phase 2：NDLサーチ / CiNii 用 Cloudflare Workers 等）</span>
            <input className="input" value={s.proxyUrl} onChange={(e) => updateSettings({ proxyUrl: e.target.value.trim() })} placeholder="https://your-proxy.example.workers.dev" />
          </label>
          <label className="block">
            <span className="label">CiNii appid（BYOK）</span>
            <input className="input" value={s.ciniiAppId} onChange={(e) => updateSettings({ ciniiAppId: e.target.value.trim() })} autoComplete="off" />
          </label>
          <label className="block">
            <span className="label">Google Books API キー（任意・レート制限緩和用）</span>
            <input className="input" type="password" value={s.googleBooksApiKey} onChange={(e) => updateSettings({ googleBooksApiKey: e.target.value.trim() })} autoComplete="off" />
          </label>
          <label className="block">
            <span className="label">Googleドライブ連携のクライアントID（通常は空欄のまま）</span>
            <input
              className="input font-mono text-xs"
              value={s.googleClientId}
              onChange={(e) => updateSettings({ googleClientId: e.target.value.trim() })}
              placeholder={import.meta.env.VITE_GOOGLE_CLIENT_ID ? '公開者の設定を使用中' : '…apps.googleusercontent.com'}
              autoComplete="off"
            />
            <span className="mt-0.5 block text-[11px] text-slate-400">自分で公開したアプリで、ビルド時に設定していない場合だけ入力します。</span>
          </label>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 危険な操作

function DangerSection() {
  return (
    <Card title="テスト・初期化">
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => run(async () => toast(`サンプル資料を ${await insertSampleData()} 件登録しました`, 'success'))}>
          サンプルデータを投入
        </button>
        <button className="btn btn-danger" onClick={() => confirm('蔵書のすべての資料を削除しますか？（読書記録は残ります。取り消せません）') && run(deleteAllItems, 'すべての資料を削除しました')}>
          全資料を削除
        </button>
        <button
          className="btn btn-danger"
          onClick={() =>
            confirm(
              'この端末のデータベースを完全に初期化しますか？蔵書と読書記録がすべて消えます（取り消せません）' +
                (getDriveState().enabled ? '\n\n⚠ Googleドライブと同期中のため、ドライブ上のデータも空になります。ドライブのデータを残したい場合は、先に保存設定から「連携を解除」してください。' : ''),
            ) && run(async () => (await resetDb(), forgetHandle()), 'データベースを初期化しました')
          }
        >
          DBを初期化
        </button>
      </div>
    </Card>
  );
}
