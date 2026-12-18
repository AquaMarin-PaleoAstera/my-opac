import { useEffect, useState } from 'react';
import { countFilteredLogs, getReadingFacets, getReadingSummary, listReadingLogs } from '../db/readingRepo';
import { useDbQuery, useDebounced } from '../lib/hooks';
import { navigate, queryParams } from '../lib/router';
import { READING_STATUSES, type ReadingLogFilter, type ReadingStatus } from '../types';
import { CoverImage } from '../components/CoverImage';
import { StarRating } from '../components/ReadingForm';
import { IconSearch } from '../components/Icons';
import { dueInfo, periodText, type DueInfo } from '../lib/reading';

const SORT_LABELS: Record<NonNullable<ReadingLogFilter['sort']>, string> = {
  borrowed_desc: '借りた日（新しい順）',
  borrowed_asc: '借りた日（古い順）',
  returned_desc: '返却・読了日（新しい順）',
  created_desc: '登録日（新しい順）',
  rating_desc: '評価（高い順）',
};

export function ReadingListPage({ path }: { path: string }) {
  const params = queryParams(path);
  const filter: ReadingLogFilter = {
    q: params.get('q') ?? '',
    status: params.get('st') ?? '',
    library: params.get('lib') ?? '',
    sort: (params.get('sort') as ReadingLogFilter['sort']) || 'borrowed_desc',
  };
  const [qInput, setQInput] = useState(filter.q ?? '');
  const debouncedQ = useDebounced(qInput, 180);
  const [limit, setLimit] = useState(200);

  const setParam = (patch: Record<string, string>) => {
    const p = queryParams(path);
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    navigate(`/reading${qs ? '?' + qs : ''}`, { replace: true });
  };

  useEffect(() => {
    if ((filter.q ?? '') !== debouncedQ) setParam({ q: debouncedQ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const key = JSON.stringify(filter);
  const { data: logs, loading } = useDbQuery(() => listReadingLogs({ ...filter, limit }), [key, limit]);
  const { data: count } = useDbQuery(() => countFilteredLogs(filter), [key]);
  const { data: summary } = useDbQuery(getReadingSummary, []);
  const { data: facets } = useDbQuery(getReadingFacets, []);

  const filtered = !!(filter.q || filter.status || filter.library);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-bold text-brand-700">読書記録</h1>
        <span className="hidden text-xs text-slate-400 sm:inline">図書館などで借りて読んだ本（蔵書とは別に記録）</span>
        <a className="btn btn-primary ml-auto" href="#/reading/new">
          ＋ 読書記録を追加
        </a>
      </div>

      {summary && summary.total > 0 && (
        <div className="grid grid-cols-3 gap-2 text-center">
          <Summary label="総記録" value={`${summary.total}件`} />
          <Summary label="借用中・読書中" value={`${summary.borrowing}冊`} onClick={() => setParam({ st: filter.status === 'borrowing' ? '' : 'borrowing' })} active={filter.status === 'borrowing'} />
          <Summary label={`${new Date().getFullYear()}年の読了`} value={`${summary.finishedThisYear}冊`} />
        </div>
      )}

      <div className="card space-y-2 p-3">
        <div className="relative">
          <IconSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="タイトル・著者・収蔵館・感想で検索"
            className="input py-2.5 pl-10 text-base"
            enterKeyHint="search"
          />
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="状況で絞り込み">
          {([['', 'すべて'], ...Object.entries(READING_STATUSES)] as [string, string][]).map(([k, v]) => (
            <button
              key={k || 'all'}
              type="button"
              onClick={() => setParam({ st: k })}
              className={`rounded-full border px-3 py-1 text-xs ${filter.status === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-auto max-w-48 py-1" value={filter.library} onChange={(e) => setParam({ lib: e.target.value })} aria-label="収蔵館で絞り込み">
            <option value="">すべての収蔵館・場所</option>
            {facets?.libraries.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select className="input w-auto py-1" value={filter.sort} onChange={(e) => setParam({ sort: e.target.value === 'borrowed_desc' ? '' : e.target.value })} aria-label="並び替え">
            {Object.entries(SORT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          {filtered && (
            <button className="text-xs text-brand-600 hover:underline" onClick={() => (setQInput(''), navigate('/reading', { replace: true }))}>
              条件をクリア
            </button>
          )}
          <span className="ml-auto text-xs text-slate-500">{count ?? '…'} 件</span>
        </div>
      </div>

      {summary && summary.total === 0 && !loading && <EmptyCard />}
      {summary && summary.total > 0 && logs && logs.length === 0 && !loading && <div className="card p-6 text-center text-sm text-slate-500">該当する記録はありません。</div>}

      {logs && logs.length > 0 && (
        <ul className="card divide-y divide-slate-100">
          {logs.map((l) => {
            const due = dueInfo(l);
            return (
              <li key={l.id}>
                <a href={`#/reading/${l.id}`} className="flex items-start gap-3 px-3 py-3 hover:bg-brand-50">
                  <CoverImage itemId={l.id} source="log" hasLocal={l.has_local_cover} url={l.cover_url} title={l.title} materialType={l.material_type} className="w-11 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ReadingStatusBadge s={l.reading_status} />
                      {due && <DueBadge info={due} />}
                      <StarRating value={l.rating} size="sm" />
                    </div>
                    <div className="truncate font-semibold text-slate-800">{l.title}</div>
                    {l.authors && <div className="truncate text-xs text-slate-500">{l.authors}</div>}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      {l.library_name && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-800">🏛 {l.library_name}</span>}
                      <span className="tabular-nums">{periodText(l)}</span>
                    </div>
                    {l.review && <p className="line-clamp-2 text-xs text-slate-600">💬 {l.review}</p>}
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      )}

      {logs && count !== undefined && logs.length < count && (
        <div className="text-center">
          <button className="btn" onClick={() => setLimit((n) => n + 200)}>
            さらに表示（残り {count - logs.length} 件）
          </button>
        </div>
      )}
    </div>
  );
}

function Summary({ label, value, onClick, active }: { label: string; value: string; onClick?: () => void; active?: boolean }) {
  const cls = `rounded-md border p-2 ${active ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white'}`;
  const body = (
    <>
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="text-base font-bold text-brand-700 tabular-nums">{value}</div>
    </>
  );
  return onClick ? (
    <button type="button" className={`${cls} hover:bg-brand-50`} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function EmptyCard() {
  return (
    <div className="card space-y-3 p-6 text-center">
      <div className="text-3xl">📖</div>
      <h2 className="font-bold text-slate-800">借りて読んだ本を記録しましょう</h2>
      <p className="mx-auto max-w-md text-sm text-slate-600">
        図書館・大学図書館・研究室などで借りた本を、借りた日・返却期限・感想と一緒に残せます。
        蔵書とは別枠で保存されるので、蔵書の冊数や購入金額の統計には混ざりません。
      </p>
      <a className="btn btn-primary" href="#/reading/new">
        ＋ 最初の読書記録を追加
      </a>
      <p className="text-xs">
        <a href="#/help?s=log" className="text-brand-600 underline underline-offset-2">
          📖 読書記録の使い方
        </a>
      </p>
    </div>
  );
}

export function ReadingStatusBadge({ s }: { s: ReadingStatus }) {
  const color: Record<ReadingStatus, string> = {
    borrowing: 'bg-sky-100 text-sky-800',
    finished: 'bg-emerald-100 text-emerald-800',
    paused: 'bg-slate-200 text-slate-600',
  };
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${color[s] ?? color.paused}`}>{READING_STATUSES[s] ?? s}</span>;
}

export function DueBadge({ info, large }: { info: DueInfo; large?: boolean }) {
  const color = info.kind === 'overdue' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800';
  if (large) return <div className={`rounded-md border px-3 py-2 text-sm font-semibold ${color}`}>⏰ {info.text}</div>;
  return <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${color}`}>⏰ {info.text}</span>;
}
