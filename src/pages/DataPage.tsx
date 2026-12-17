import { useRef, useState, type ReactNode } from 'react';
import { findDuplicates, getStats, deleteAllItems } from '../db/repo';
import { dbInfo, resetDb, type InitResult } from '../db/client';
import { useDbQuery, toast } from '../lib/hooks';
import {
  supportsFsAccess, openWithPicker, openFromFile, saveToCurrentHandle, saveAsWithPicker, downloadDb,
  currentFileName, onFileHandleChange, forgetHandle,
} from '../lib/fileAccess';
import { exportCsv, exportJson } from '../lib/export';
import { useSettings, updateSettings } from '../lib/settings';
import { insertSampleData } from '../db/sample';
import { formatBytes } from '../lib/image';
import { MATERIAL_TYPES, STATUSES, type ItemStatus, type MaterialType } from '../types';
import { volIssue, yen } from '../lib/format';
import { useEffect } from 'react';
import { IconX } from '../components/Icons';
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState(currentFileName());
  useEffect(() => onFileHandleChange(setFileName), []);
  const { data: info } = useDbQuery(dbInfo, []);

  const confirmReplace = () => confirm('現在のブラウザ内データを、選択したファイルの内容で置き換えます。よろしいですか？\n（必要なら先に「ダウンロード保存」でバックアップしてください）');

  return (
    <Card
      title="ファイル操作（.sqlite）"
      desc={
        <>
          データはブラウザ内（{init.mode === 'opfs-sahpool' ? 'OPFS / opfs-sahpool' : 'IndexedDB'}）に自動保存されます。
          Google Drive / iCloud / Dropbox / OneDrive 等の同期フォルダにある .sqlite を開いて保存すれば、端末間でデータを持ち運べます。
          {supportsFsAccess ? ' このブラウザはファイルへの直接上書き保存に対応しています。' : ' このブラウザはファイルの直接上書きに非対応のため、ファイル選択とダウンロードで入出力します。'}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="chip">SQLite {init.sqliteVersion}</span>
        {info && <span className="chip">DBサイズ {formatBytes(info.sizeBytes)}</span>}
        {fileName ? (
          <span className="chip border-brand-100 bg-brand-50 text-brand-700">
            📄 接続中: {fileName}
            <button onClick={forgetHandle} title="ファイルとの接続を解除">
              <IconX width={12} height={12} />
            </button>
          </span>
        ) : (
          <span className="chip">外部ファイル未接続</span>
        )}
      </div>
      <button className="btn btn-primary mb-3 w-full sm:w-auto" onClick={() => setStorageModalOpen(true)}>
        💾 保存先・バックアップ設定を開く
      </button>
      <div className="flex flex-wrap gap-2">
        {supportsFsAccess ? (
          <button className="btn" onClick={() => confirmReplace() && run(openWithPicker, 'ファイルを開きました')}>
            .sqlite を開く
          </button>
        ) : (
          <button className="btn" onClick={() => confirmReplace() && inputRef.current?.click()}>
            .sqlite を開く
          </button>
        )}
        {supportsFsAccess && fileName && (
          <button className="btn btn-primary" onClick={() => run(saveToCurrentHandle, `${fileName} に上書き保存しました`)}>
            上書き保存
          </button>
        )}
        {supportsFsAccess && (
          <button className="btn" onClick={() => run(saveAsWithPicker, '保存しました')}>
            名前を付けて保存
          </button>
        )}
        <button className="btn" onClick={() => run(downloadDb, 'ダウンロードしました')}>
          ダウンロード保存
        </button>
        <span className="mx-1 hidden border-l border-slate-200 sm:block" />
        <button className="btn" onClick={() => run(exportCsv)}>
          CSV エクスポート
        </button>
        <button className="btn" onClick={() => run(exportJson)}>
          JSON エクスポート
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3,application/x-sqlite3,application/octet-stream"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void run(() => openFromFile(f), `${f.name} を読み込みました`);
        }}
      />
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
    <Card title="設定" desc="設定値はこのブラウザの localStorage にのみ保存され、.sqlite ファイルや外部には送信されません。">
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
        <button className="btn btn-danger" onClick={() => confirm('すべての資料を削除しますか？（取り消せません）') && run(deleteAllItems, 'すべての資料を削除しました')}>
          全資料を削除
        </button>
        <button
          className="btn btn-danger"
          onClick={() => confirm('ブラウザ内のデータベースを完全に初期化しますか？（取り消せません）') && run(async () => (await resetDb(), forgetHandle()), 'データベースを初期化しました')}
        >
          DBを初期化
        </button>
      </div>
    </Card>
  );
}
