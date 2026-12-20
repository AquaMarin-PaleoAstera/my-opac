/** CSV / Excel 取り込みダイアログ（ファイル選択 → 内容の確認 → 取り込み） */
import { useEffect, useRef, useState } from 'react';
import {
  ImportFileError, parseTable, planImport, readTableFile, runImport,
  type DuplicateMode, type ImportKind, type ImportPlan, type ImportResult, type ParsedTable,
} from '../lib/importer';
import { toast } from '../lib/hooks';

const KIND_LABEL: Record<ImportKind, { name: string; unit: string; dupRule: string }> = {
  items: {
    name: '蔵書',
    unit: '冊',
    dupRule: '「同じ資料」とは、IDかISBNが一致するもの、またはタイトル・巻・号がすべて一致するものです。',
  },
  reading: {
    name: '読書記録',
    unit: '件',
    dupRule: '「同じ記録」とは、IDが一致するもの、または同じ本（ISBNかタイトル）で借りた日も同じものです。',
  },
};

const MODES: { id: DuplicateMode; label: string; desc: string }[] = [
  { id: 'skip', label: '飛ばす（おすすめ）', desc: 'すでに登録済みのものは取り込みません。同じファイルを2回読み込んでも増えません。' },
  { id: 'update', label: '上書きして更新', desc: 'ファイルの内容で登録済みのデータを書き換えます。空欄のセルは今の値を残します。' },
  { id: 'add', label: 'すべて新しく追加', desc: '重複を気にせず、全行を新しいデータとして追加します。' },
];

type Step =
  | { s: 'pick' }
  | { s: 'reading' }
  | { s: 'confirm'; table: ParsedTable; plan: ImportPlan; fileName: string }
  | { s: 'running'; done: number; total: number }
  | { s: 'done'; result: ImportResult };

export function ImportModal({ kind, onClose }: { kind: ImportKind; onClose: () => void }) {
  const [step, setStep] = useState<Step>({ s: 'pick' });
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<DuplicateMode>('skip');
  const inputRef = useRef<HTMLInputElement>(null);
  const k = KIND_LABEL[kind];
  const busy = step.s === 'reading' || step.s === 'running';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function pick(file: File) {
    setError(null);
    setStep({ s: 'reading' });
    try {
      const sheets = await readTableFile(file);
      const table = parseTable(sheets, kind);
      if (!table.records.length) throw new ImportFileError('取り込める行がありませんでした（タイトルが入っている行が見つかりません）。');
      const plan = await planImport(table);
      setStep({ s: 'confirm', table, plan, fileName: file.name });
    } catch (e) {
      setError(e instanceof ImportFileError ? e.message : `読み込みに失敗しました：${(e as Error).message}`);
      setStep({ s: 'pick' });
    }
  }

  async function start(table: ParsedTable) {
    setStep({ s: 'running', done: 0, total: table.records.length });
    try {
      const result = await runImport(table, mode, (done, total) => {
        if (done % 25 === 0 || done === total) setStep({ s: 'running', done, total });
      });
      setStep({ s: 'done', result });
      toast(`${k.name}を取り込みました（追加 ${result.added}・更新 ${result.updated}・スキップ ${result.skipped}）`, 'success');
    } catch (e) {
      setError(`取り込みに失敗しました。データは変更されていません。（${(e as Error).message}）`);
      setStep({ s: 'pick' });
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${k.name}をCSV・Excelから取り込む`}
        className="sheet-safe max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-base font-bold text-brand-700">{k.name}を CSV・Excel から取り込む</h2>
          <button className="btn btn-ghost ml-auto px-2 text-lg leading-none" onClick={onClose} disabled={busy} aria-label="閉じる">
            ×
          </button>
        </div>

        {error && <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}

        {(step.s === 'pick' || step.s === 'reading') && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">
              このアプリで書き出した CSV・Excel のほか、自分で作った表も読み込めます。1行目（または表題の下）に
              <b>「タイトル」</b>の見出しがある列が必要です。そのほか「著者」「出版社」「ISBN」
              {kind === 'items' ? '「配架場所」「タグ」' : '「収蔵館」「借りた日」「返却日」「評価」'}などの見出しを自動で見分けます。
            </p>
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void pick(file);
              }}
            />
            <button className="btn btn-primary w-full py-3" disabled={step.s === 'reading'} onClick={() => inputRef.current?.click()}>
              {step.s === 'reading' ? '読み込み中…' : '📂 ファイルを選ぶ（.csv / .xlsx）'}
            </button>
            <ul className="list-inside list-disc space-y-0.5 text-[11px] text-slate-500">
              <li>文字コードは UTF-8・Shift_JIS のどちらでも読めます。</li>
              <li>Excel はいちばん見出しが合うシートを使います。古い .xls 形式は .xlsx で保存し直してください。</li>
              <li>取り込む前に、件数と内容を確認する画面が出ます。この段階ではまだ何も変わりません。</li>
            </ul>
          </div>
        )}

        {step.s === 'confirm' && (
          <ConfirmView
            kind={kind}
            table={step.table}
            plan={step.plan}
            fileName={step.fileName}
            mode={mode}
            setMode={setMode}
            onBack={() => setStep({ s: 'pick' })}
            onStart={() => void start(step.table)}
          />
        )}

        {step.s === 'running' && (
          <div className="space-y-2 py-6 text-center text-sm">
            <p>取り込み中… {step.done} / {step.total}</p>
            <div className="mx-auto h-2 max-w-xs overflow-hidden rounded bg-slate-100">
              <div className="h-full bg-brand-500 transition-all" style={{ width: `${(step.done / Math.max(1, step.total)) * 100}%` }} />
            </div>
          </div>
        )}

        {step.s === 'done' && (
          <div className="space-y-3 text-sm">
            <p className="rounded-md bg-emerald-50 p-3 text-emerald-800">
              ✓ 取り込みが終わりました。
              <br />
              新しく追加 <b>{step.result.added}</b> {k.unit} ／ 上書き更新 <b>{step.result.updated}</b> {k.unit} ／ 飛ばした{' '}
              <b>{step.result.skipped}</b> {k.unit}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn" onClick={() => setStep({ s: 'pick' })}>
                続けて別のファイルを取り込む
              </button>
              <a className="btn btn-primary" href={kind === 'items' ? '#/' : '#/reading'} onClick={onClose}>
                {k.name}を見る
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ConfirmView(props: {
  kind: ImportKind;
  table: ParsedTable;
  plan: ImportPlan;
  fileName: string;
  mode: DuplicateMode;
  setMode: (m: DuplicateMode) => void;
  onBack: () => void;
  onStart: () => void;
}) {
  const { kind, table, plan, fileName, mode, setMode } = props;
  const k = KIND_LABEL[kind];
  const willAdd = mode === 'add' ? plan.total : plan.total - plan.duplicates;
  const willUpdate = mode === 'update' ? plan.duplicates : 0;
  const willSkip = mode === 'skip' ? plan.duplicates : 0;

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md bg-slate-50 p-3">
        <div className="truncate font-semibold" title={fileName}>
          📄 {fileName}
          {table.sheetName !== fileName && <span className="ml-1 text-xs font-normal text-slate-500">（シート「{table.sheetName}」）</span>}
        </div>
        <div className="mt-1">
          取り込める行：<b>{plan.total}</b> {k.unit}
          {plan.duplicates > 0 && <span className="text-amber-700">（うち登録済みと同じもの {plan.duplicates} {k.unit}）</span>}
        </div>
        {table.noTitleLines.length > 0 && (
          <div className="mt-1 text-xs text-amber-700">
            タイトルが空のため取り込まない行：{table.noTitleLines.slice(0, 12).join('・')}行目
            {table.noTitleLines.length > 12 && ` ほか${table.noTitleLines.length - 12}行`}
          </div>
        )}
      </div>

      {table.looksLikeOther && (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          ⚠ このファイルは{kind === 'items' ? '読書記録' : '蔵書'}を書き出したもののようです。
          {kind === 'items' ? '読書記録' : '蔵書'}として取り込む場合は、いったん閉じて「{kind === 'items' ? '読書記録' : '蔵書'}を取り込む」から選び直してください。
        </p>
      )}

      <div>
        <h3 className="mb-1 text-xs font-bold text-slate-500">読み取る列</h3>
        <div className="flex flex-wrap gap-1">
          {table.recognized.map((r) => (
            <span key={r.header} className="chip bg-brand-50 text-brand-700" title={`→ ${r.label}`}>
              {r.header}
              {r.header !== r.label && <span className="text-slate-400"> → {r.label}</span>}
            </span>
          ))}
        </div>
        {table.ignored.length > 0 && (
          <p className="mt-1 text-[11px] text-slate-400">使わない列：{table.ignored.join('、')}</p>
        )}
      </div>

      <div>
        <h3 className="mb-1 text-xs font-bold text-slate-500">内容の確認（先頭 {plan.preview.length} 件）</h3>
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {plan.preview.map((p) => (
            <li key={p.line} className="flex items-start gap-2 px-2 py-1.5">
              <span className="w-10 shrink-0 pt-0.5 text-right text-[10px] text-slate-400">{p.line}行</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{p.title}</div>
                {p.sub && <div className="truncate text-xs text-slate-500">{p.sub}</div>}
              </div>
              {p.duplicate && <span className="chip shrink-0 bg-amber-50 text-[10px] text-amber-700">登録済み</span>}
            </li>
          ))}
        </ul>
      </div>

      {plan.duplicates > 0 && (
        <fieldset>
          <legend className="mb-1 text-xs font-bold text-slate-500">登録済みと同じものがあったとき</legend>
          <div className="space-y-1.5">
            {MODES.map((m) => (
              <label key={m.id} className={`flex cursor-pointer gap-2 rounded-md border p-2 ${mode === m.id ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                <input type="radio" name="dupmode" className="mt-0.5" checked={mode === m.id} onChange={() => setMode(m.id)} />
                <span>
                  <span className="font-semibold">{m.label}</span>
                  <span className="block text-[11px] text-slate-500">{m.desc}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">{k.dupRule}</p>
        </fieldset>
      )}

      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-slate-100 bg-white px-4 py-3">
        <span className="text-xs text-slate-600">
          追加 {willAdd}
          {willUpdate > 0 && ` ／ 更新 ${willUpdate}`}
          {willSkip > 0 && ` ／ 飛ばす ${willSkip}`}
        </span>
        <button className="btn ml-auto" onClick={props.onBack}>
          選び直す
        </button>
        <button className="btn btn-primary" disabled={willAdd + willUpdate === 0} onClick={props.onStart}>
          {k.name}に取り込む
        </button>
      </div>
    </div>
  );
}
