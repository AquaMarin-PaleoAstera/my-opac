import { useRef, useState } from 'react';
import { BarcodeScanner } from './BarcodeScanner';
import { CoverImage } from './CoverImage';
import { IconBarcode, IconSearch } from './Icons';
import { detectQuery, fillMissing, lookup } from '../api';
import { describeQuery, type BibCandidate } from '../api/types';
import { formatIsbn13 } from '../lib/isbn';

type Mode = 'search' | 'scan';

interface Props {
  /** 書誌が決まったとき（ISBNで詳細を補った候補） */
  onPick: (c: BibCandidate) => void;
  /** 最初から開いておくか */
  defaultOpen?: boolean;
}

/**
 * 書誌の自動入力パネル（蔵書の「登録」画面と同じ検索先・バーコード読取を利用）。
 * 読書記録の登録・編集フォームの上に置いて使う。
 */
export function BibLookup({ onPick, defaultOpen }: Props) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [mode, setMode] = useState<Mode>('search');
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<BibCandidate[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const finish = (c: BibCandidate, msg: string) => {
    onPick(c);
    setStatus(msg);
    setCandidates(null);
    setOpen(false);
  };

  const byIsbn = async (isbn: string) => {
    setBusy(true);
    setStatus(`ISBN ${formatIsbn13(isbn)} を検索中…`);
    try {
      const res = await lookup({ kind: 'isbn', value: isbn }, undefined, {
        onProgress: (p) => p.pending.length && setStatus(`ISBN ${formatIsbn13(isbn)}：${p.pending.join('・')} で検索中…（少し時間がかかります）`),
      });
      if (res.candidates[0]) finish(res.candidates[0], `✓ ${res.candidates[0].source} から書誌を自動入力しました。内容を確認してください。`);
      else {
        finish(
          { source: '手入力', title: '', authors: [], identifiers: [{ id_type: 'ISBN', id_value: isbn }] },
          '書誌データが見つかりませんでした。ISBNだけ入れたので、書名などを手入力してください。',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    const q = detectQuery(query);
    if (!q.value) return;
    if (q.kind === 'isbn') return void byIsbn(q.value);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setCandidates(null);
    setStatus(`「${describeQuery(q)}」を検索中…`);
    try {
      const res = await lookup(q, ac.signal, {
        onProgress: (p) => {
          if (ac.signal.aborted) return;
          setCandidates(p.candidates);
          if (p.pending.length) setStatus(`${p.candidates.length} 件見つかりました。${p.pending.join('・')} の応答を待っています…`);
        },
      });
      if (ac.signal.aborted) return;
      setCandidates(res.candidates);
      setStatus(
        res.unsupported
          ? 'この種類の検索には対応していません。手入力してください。'
          : `${res.candidates.length} 件` +
              (res.candidates.length ? '。該当する本を選んでください。' : '。言葉を減らす・別の表記で試してください。') +
              (res.errors.length ? `\n一部の検索先に接続できませんでした：${res.errors.join(' ／ ')}` : ''),
      );
    } finally {
      if (abortRef.current === ac) setBusy(false);
    }
  };

  const pick = async (c: BibCandidate) => {
    const isbn = c.identifiers.find((i) => i.id_type === 'ISBN')?.id_value;
    let full = c;
    if (isbn) {
      setBusy(true);
      setStatus(`「${c.title}」の詳しい書誌を取得中…`);
      try {
        const res = await lookup({ kind: 'isbn', value: isbn }, undefined, { noFallback: true });
        if (res.candidates[0]) full = fillMissing(c, res.candidates[0]);
      } finally {
        setBusy(false);
      }
    }
    finish(full, `✓ ${full.source} の書誌を自動入力しました。内容を確認してください。`);
  };

  if (!open) {
    return (
      <div className="space-y-2">
        <button type="button" className="btn w-full justify-center border-dashed border-brand-500/40 bg-brand-50 text-brand-700 hover:bg-brand-100" onClick={() => setOpen(true)}>
          <IconBarcode width={18} height={18} /> バーコード・ISBN・キーワードで書誌を自動入力
        </button>
        {status && <Status text={status} />}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-brand-100 bg-brand-50/50 p-3">
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              ['search', 'ISBN・キーワード検索', IconSearch],
              ['scan', 'バーコード読取', IconBarcode],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs sm:text-sm ${mode === m ? 'bg-white font-semibold text-brand-700 shadow-sm' : 'text-slate-600'}`}
            >
              <Icon width={16} height={16} />
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost shrink-0 px-2 text-xs" onClick={() => (abortRef.current?.abort(), setOpen(false))}>
          閉じる
        </button>
      </div>

      {mode === 'scan' ? (
        <div className="space-y-1">
          <BarcodeScanner
            paused={busy}
            onDetect={(code, kind) => {
              if (kind === 'isbn') void byIsbn(code);
              else setStatus('雑誌のバーコード（定期刊行物コード）は自動入力できません。誌名・巻号を手入力してください。');
            }}
          />
          <p className="text-center text-[11px] text-slate-500">本の裏表紙の ISBN バーコード（978/979 から始まるもの）を写してください。</p>
        </div>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input
            className="input text-base"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ISBN／書名・著者名などのキーワード"
            enterKeyHint="search"
          />
          <button className="btn btn-primary shrink-0" disabled={busy || !query.trim()}>
            {busy ? '検索中…' : '検索'}
          </button>
        </form>
      )}

      {status && <Status text={status} />}

      {candidates && candidates.length > 0 && (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white">
          {candidates.map((c, i) => (
            <li key={i}>
              <button type="button" className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-brand-50" onClick={() => void pick(c)} disabled={busy}>
                <CoverImage itemId={`lk-${i}`} hasLocal={0} url={c.cover_url ?? null} title={c.title} materialType={c.material_type ?? 'book'} className="w-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-800">
                    {c.title}
                    {c.volume ? ` ${c.volume}` : ''}
                  </div>
                  <div className="text-xs text-slate-500">{[c.authors.map((a) => a.name).join(', '), c.publisher, c.published_date].filter(Boolean).join(' ／ ')}</div>
                  <div className="text-[10px] text-slate-400">{c.source}</div>
                </div>
                <span className="btn shrink-0 py-1 text-xs">選択</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Status({ text }: { text: string }) {
  return (
    <div className="rounded-md border border-brand-100 bg-white px-3 py-2 text-xs whitespace-pre-line text-brand-700" role="status">
      {text}
    </div>
  );
}
