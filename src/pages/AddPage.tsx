import { useRef, useState } from 'react';
import { lsKey } from '../lib/ns';
import { ItemForm } from '../components/ItemForm';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { CoverImage } from '../components/CoverImage';
import { IconBarcode, IconCamera, IconSearch } from '../components/Icons';
import { applyCandidate, emptyDraft } from '../lib/draft';
import { detectQuery, fillMissing, lookup } from '../api';
import { describeQuery, type BibCandidate, type BibQuery } from '../api/types';
import { findByIdentifier, findMagazineByCode, saveItem } from '../db/repo';
import { loadCarryOver, saveCarryOver } from '../lib/settings';
import { navigate, queryParams } from '../lib/router';
import { toast } from '../lib/hooks';
import { magazineCodeOf, normalizeIsbn, formatIsbn13 } from '../lib/isbn';
import type { ItemDraft } from '../types';

type Tab = 'scan' | 'search' | 'manual';

const TABS: { id: Tab; label: string; icon: typeof IconBarcode }[] = [
  { id: 'scan', label: 'バーコード読取', icon: IconBarcode },
  { id: 'search', label: 'ID・キーワード検索', icon: IconSearch },
  { id: 'manual', label: '手入力・カメラ', icon: IconCamera },
];

const CONT_KEY = lsKey('continuous');

export function AddPage({ path }: { path: string }) {
  const tab = (queryParams(path).get('tab') as Tab) || 'scan';
  const [continuous, setContinuous] = useState(() => localStorage.getItem(CONT_KEY) === '1');
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [manualDraft, setManualDraft] = useState<ItemDraft>(() => baseDraft(false, 'catalog'));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<{ id: string; title: string }[]>([]);
  const [busy, setBusy] = useState(false);

  // 検索タブ
  const [query, setQuery] = useState('');
  const [showAdv, setShowAdv] = useState(false);
  const [advTitle, setAdvTitle] = useState('');
  const [advAuthor, setAdvAuthor] = useState('');
  const [advPublisher, setAdvPublisher] = useState('');
  const [candidates, setCandidates] = useState<BibCandidate[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  function baseDraft(cont = continuous, type: ItemDraft['material_type'] = 'book'): ItemDraft {
    const d = emptyDraft(type);
    if (cont) {
      const c = loadCarryOver();
      if (c) {
        d.acquired_date = c.acquired_date;
        d.acquired_from = c.acquired_from;
        d.location = c.location;
        d.acquisition_type = c.acquisition_type as ItemDraft['acquisition_type'];
      }
    }
    return d;
  }

  const switchTab = (t: Tab) => {
    setDraft(null);
    setCandidates(null);
    setStatus(null);
    navigate(`/add?tab=${t}`, { replace: true });
  };

  // ---------------------------------------------------------------- ISBN / 雑誌JAN 処理

  const handleIsbn = async (isbn: string) => {
    setBusy(true);
    setStatus(`ISBN ${formatIsbn13(isbn)} を検索中…`);
    try {
      const dup = await findByIdentifier('ISBN', isbn);
      const res = await lookup({ kind: 'isbn', value: isbn }, undefined, {
        onProgress: (p) => p.pending.length && setStatus(`ISBN ${formatIsbn13(isbn)}：見つからないため ${p.pending.join('・')} で検索中…（少し時間がかかります）`),
      });
      const base = baseDraft();
      base.identifiers = [{ id_type: 'ISBN', id_value: isbn }];
      if (res.candidates[0]) {
        setDraft(applyCandidate(base, res.candidates[0]));
        setStatus(`${res.candidates[0].source} から書誌を取得しました。` + (dup.length ? ` ⚠ 既に ${dup.length} 件登録済みです（${dup[0].title}）` : ''));
      } else {
        setDraft(base);
        setStatus(
          '書誌データが見つかりませんでした。下の欄に手入力して登録できます。' +
            (res.errors.length ? `\n一部の検索先に接続できませんでした：${res.errors.join(' ／ ')}` : ''),
        );
      }
      if (dup.length) toast(`このISBNは既に登録されています：${dup[0].title}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMagazine = async (jan: string) => {
    const code = magazineCodeOf(jan)!;
    const prev = await findMagazineByCode(code);
    const base = baseDraft(continuous, 'journal');
    base.identifiers = [{ id_type: 'JAN', id_value: jan }];
    if (prev) {
      base.series_title = prev.series_title || prev.title;
      base.title = prev.series_title || prev.title;
      base.publisher = prev.publisher;
      base.material_type = prev.material_type;
      setStatus(`雑誌コード ${code}：過去に登録した「${base.series_title}」の情報を引き継ぎました。巻号を入力してください。`);
    } else {
      setStatus(`定期刊行物コード（雑誌コード ${code}）を読み取りました。雑誌の書誌APIはないため、誌名・巻号を入力してください（次回から同じ誌名を自動補完します）。`);
    }
    setDraft(base);
  };

  // ---------------------------------------------------------------- 検索タブ

  const runSearch = async () => {
    const adv = { title: advTitle.trim(), author: advAuthor.trim(), publisher: advPublisher.trim() };
    const hasAdv = showAdv && !!(adv.title || adv.author || adv.publisher);
    const q: BibQuery = hasAdv
      ? { kind: 'keyword', value: query.normalize('NFKC').trim(), ...adv }
      : detectQuery(query);
    if (!q.value && !hasAdv) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setCandidates(null);
    setDraft(null);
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
      if (res.unsupported) {
        setStatus(
          q.kind === 'ncid'
            ? 'NCID検索は CiNii Research API（Phase 2：プロキシ設定）で対応予定です。現在は手入力で登録してください。'
            : 'この種類の検索に対応するソースがありません。',
        );
        setCandidates([]);
        return;
      }
      setCandidates(res.candidates);
      setStatus(
        `${{ isbn: 'ISBN', issn: 'ISSN', ncid: 'NCID', keyword: 'キーワード' }[q.kind]}検索：${res.candidates.length} 件` +
          (res.candidates.length ? '' : '。言葉を減らす・別の表記（ひらがな／カタカナ、原題）で試す・詳細検索で著者名だけにする、などをお試しください。') +
          (res.errors.length ? `\n一部の検索先に接続できませんでした：${res.errors.join(' ／ ')}` : ''),
      );
    } finally {
      if (abortRef.current === ac) setBusy(false);
    }
  };

  const pickCandidate = async (c: BibCandidate) => {
    const isbn = c.identifiers.find((i) => i.id_type === 'ISBN')?.id_value;
    let full = c;
    if (isbn) {
      // キーワード検索の結果は項目が少ないことがあるので、ISBNで書影・価格・内容紹介などを補う
      setBusy(true);
      setStatus(`「${c.title}」の詳しい書誌を取得中…`);
      try {
        const res = await lookup({ kind: 'isbn', value: isbn }, undefined, { noFallback: true });
        if (res.candidates[0]) full = fillMissing(c, res.candidates[0]);
      } finally {
        setBusy(false);
      }
    }
    setDraft(applyCandidate(baseDraft(), full));
    setStatus(`${full.source} の書誌を読み込みました。内容を確認して登録してください。`);
    if (isbn) {
      const dup = await findByIdentifier('ISBN', isbn);
      if (dup.length) toast(`このISBNは既に登録されています：${dup[0].title}`, 'error');
    }
  };

  // ---------------------------------------------------------------- 保存

  const save = async (d: ItemDraft, isManual = false) => {
    setSaving(true);
    try {
      const id = await saveItem(d);
      toast(`「${d.title}」を登録しました`, 'success');
      if (continuous) {
        saveCarryOver({ acquired_date: d.acquired_date, acquired_from: d.acquired_from, location: d.location, acquisition_type: d.acquisition_type });
        setLastSaved((l) => [{ id, title: d.title }, ...l].slice(0, 10));
        setDraft(null);
        setCandidates(null);
        setQuery('');
        setStatus('続けて次の資料を読み取れます。');
        if (isManual) setManualDraft(baseDraft(true, d.material_type));
      } else {
        navigate(`/item/${id}`);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleContinuous = (v: boolean) => {
    setContinuous(v);
    localStorage.setItem(CONT_KEY, v ? '1' : '0');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-bold text-brand-700">クイック登録</h1>
        <label className="ml-auto flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm">
          <input type="checkbox" checked={continuous} onChange={(e) => toggleContinuous(e.target.checked)} />
          連続登録モード
          <span className="hidden text-xs text-slate-400 sm:inline">（入手日・入手先・配架場所を引き継ぐ）</span>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => switchTab(t.id)}
            className={`flex flex-col items-center gap-0.5 rounded-md px-2 py-2 text-xs sm:flex-row sm:justify-center sm:gap-2 sm:text-sm ${tab === t.id ? 'bg-white font-semibold text-brand-700 shadow-sm' : 'text-slate-600'}`}
          >
            <t.icon width={18} height={18} />
            {t.label}
          </button>
        ))}
      </div>

      {continuous && lastSaved.length > 0 && (
        <div className="card p-3 text-xs">
          <div className="mb-1 font-semibold text-slate-500">このセッションで登録した資料</div>
          <div className="flex flex-wrap gap-1.5">
            {lastSaved.map((s) => (
              <a key={s.id} href={`#/item/${s.id}`} className="chip hover:bg-brand-50">
                {s.title}
              </a>
            ))}
          </div>
        </div>
      )}

      {tab === 'scan' && (
        <div className="space-y-3">
          {!draft && (
            <div className="card space-y-3 p-3">
              <BarcodeScanner
                paused={busy}
                onDetect={(code, kind) => {
                  if (kind === 'isbn') void handleIsbn(code);
                  else void handleMagazine(code);
                }}
              />
              <p className="text-center text-xs text-slate-500">ISBN（978/979）と定期刊行物コード（491x：4910・4912 など）を認識します。</p>
              <ManualIsbn onSubmit={(isbn) => void handleIsbn(isbn)} disabled={busy} />
            </div>
          )}
          {status && <StatusBar text={status} />}
          {draft && (
            <div className="card p-3 sm:p-5">
              <ItemForm
                value={draft}
                onChange={setDraft}
                onSubmit={() => save(draft)}
                saving={saving}
                submitLabel={continuous ? '登録して次へ' : '登録'}
                footerExtra={
                  <button type="button" className="btn" onClick={() => (setDraft(null), setStatus(null))}>
                    読取に戻る
                  </button>
                }
              />
            </div>
          )}
        </div>
      )}

      {tab === 'search' && (
        <div className="space-y-3">
          <form
            className="card space-y-2 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
          >
            <div className="flex gap-2">
              <input
                className="input text-base"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={showAdv ? 'キーワード（任意）' : 'ISBN / ISSN / 書名・著者名などのキーワード'}
                enterKeyHint="search"
              />
              <button className="btn btn-primary shrink-0" disabled={busy || !(query.trim() || (showAdv && (advTitle.trim() || advAuthor.trim() || advPublisher.trim())))}>
                {busy ? '検索中…' : '検索'}
              </button>
            </div>
            <button type="button" className="text-xs text-brand-600 underline-offset-2 hover:underline" onClick={() => setShowAdv((v) => !v)} aria-expanded={showAdv}>
              {showAdv ? '▲ 詳細検索を閉じる' : '▼ 書名・著者・出版者を分けて検索'}
            </button>
            {showAdv && (
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="block">
                  <span className="label">書名</span>
                  <input className="input" type="search" value={advTitle} onChange={(e) => setAdvTitle(e.target.value)} enterKeyHint="search" />
                </label>
                <label className="block">
                  <span className="label">著者・編者</span>
                  <input className="input" type="search" value={advAuthor} onChange={(e) => setAdvAuthor(e.target.value)} enterKeyHint="search" />
                </label>
                <label className="block">
                  <span className="label">出版者</span>
                  <input className="input" type="search" value={advPublisher} onChange={(e) => setAdvPublisher(e.target.value)} enterKeyHint="search" />
                </label>
              </div>
            )}
            <p className="text-[11px] text-slate-400">検索先：国立国会図書館サーチ（和書）・Open Library（洋書）・Google Books。結果は届いた順に表示されます。</p>
          </form>
          {status && <StatusBar text={status} />}
          {candidates && !draft && candidates.length > 0 && (
            <ul className="card divide-y divide-slate-100">
              {candidates.map((c, i) => (
                <li key={i}>
                  <button className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-brand-50" onClick={() => void pickCandidate(c)}>
                    <CoverImage itemId={`cand-${i}`} hasLocal={0} url={c.cover_url ?? null} title={c.title} materialType={c.material_type ?? 'book'} className="w-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-800">
                        {c.title}
                        {c.volume ? ` ${c.volume}` : ''}
                      </div>
                      {c.subtitle && <div className="text-xs text-slate-500">{c.subtitle}</div>}
                      <div className="text-xs text-slate-500">{[c.authors.map((a) => a.name).join(', '), c.publisher, c.published_date].filter(Boolean).join(' ／ ')}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {c.source} {c.identifiers.map((x) => `${x.id_type}:${x.id_value}`).join(' ')}
                      </div>
                    </div>
                    <span className="btn shrink-0 py-1 text-xs">選択</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {draft && (
            <div className="card p-3 sm:p-5">
              <ItemForm
                value={draft}
                onChange={setDraft}
                onSubmit={() => save(draft)}
                saving={saving}
                submitLabel={continuous ? '登録して次へ' : '登録'}
                footerExtra={
                  <button type="button" className="btn" onClick={() => setDraft(null)}>
                    候補に戻る
                  </button>
                }
              />
            </div>
          )}
        </div>
      )}

      {tab === 'manual' && (
        <div className="card p-3 sm:p-5">
          <p className="mb-4 text-xs text-slate-500">ISBNのない展示図録・同人誌・抜刷などはこちら。表紙を撮影すると自動でWebP圧縮して保存します。</p>
          <ItemForm value={manualDraft} onChange={setManualDraft} onSubmit={() => save(manualDraft, true)} saving={saving} coverFirst submitLabel={continuous ? '登録して次へ' : '登録'} />
        </div>
      )}
    </div>
  );
}

function StatusBar({ text }: { text: string }) {
  return <div className="whitespace-pre-line rounded-md border border-brand-100 bg-brand-50 px-3 py-2 text-sm text-brand-700" role="status">{text}</div>;
}

function ManualIsbn({ onSubmit, disabled }: { onSubmit: (isbn: string) => void; disabled?: boolean }) {
  const [v, setV] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const isbn = normalizeIsbn(v);
        if (!isbn) {
          toast('ISBNの形式またはチェックディジットが正しくありません', 'error');
          return;
        }
        onSubmit(isbn);
        setV('');
      }}
    >
      <input className="input font-mono" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder="ISBNを直接入力（10桁/13桁）" />
      <button className="btn shrink-0" disabled={disabled || !v}>
        取得
      </button>
    </form>
  );
}
