import { useEffect, useMemo, useState } from 'react';
import { listItems, getFacets, countItems, countFiltered } from '../db/repo';
import { useDbQuery, useDebounced, toast } from '../lib/hooks';
import { navigate, queryParams } from '../lib/router';
import { useSettings, updateSettings } from '../lib/settings';
import { MATERIAL_TYPES, STATUSES, type ItemFilter, type ItemSummary, type MaterialType, type ItemStatus } from '../types';
import { CoverImage } from '../components/CoverImage';
import { IconGrid, IconLayers, IconList, IconSearch, IconX } from '../components/Icons';
import { compareVolIssue, volIssue } from '../lib/format';
import { insertSampleData } from '../db/sample';
import { ShareModal } from '../components/ShareModal';
import { useAppName } from '../lib/appName';
import { setAboutModalOpen, setStorageModalOpen } from '../lib/ui';

type View = 'list' | 'grid' | 'series';

/** 複数選択モード（共有・出力の対象指定用） */
interface Sel {
  on: boolean;
  has: (id: string) => boolean;
  toggle: (id: string) => void;
}

function Check({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-transparent'}`}>
      ✓
    </span>
  );
}

export function HomePage({ path }: { path: string }) {
  const params = queryParams(path);
  const settings = useSettings();
  const view = (params.get('view') as View) || settings.defaultView;
  const filter: ItemFilter = {
    q: params.get('q') ?? '',
    material_type: params.get('type') ?? '',
    status: params.get('status') ?? '',
    location: params.get('loc') ?? '',
    tag: params.get('tag') ?? '',
    sort: (params.get('sort') as ItemFilter['sort']) || 'updated',
  };
  const [qInput, setQInput] = useState(filter.q ?? '');
  const debouncedQ = useDebounced(qInput, 180);
  const [limit, setLimit] = useState(200);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [shareOpen, setShareOpen] = useState(false);
  const sel: Sel = {
    on: selectMode,
    has: (id) => selected.has(id),
    toggle: (id) =>
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
  };

  const setParam = (patch: Record<string, string>) => {
    const p = queryParams(path);
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    navigate('/' + (s ? '?' + s : ''), { replace: true });
  };

  useEffect(() => {
    if ((filter.q ?? '') !== debouncedQ) setParam({ q: debouncedQ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const effLimit = view === 'series' ? 5000 : limit;
  const { data: items, loading } = useDbQuery(
    () => listItems({ ...filter, limit: effLimit + 1 }),
    [filter.q, filter.material_type, filter.status, filter.location, filter.tag, filter.sort, effLimit],
  );
  const { data: facets } = useDbQuery(getFacets, []);
  const { data: total } = useDbQuery(countItems, []);
  const { data: filteredCount } = useDbQuery(() => countFiltered(filter), [filter.q, filter.material_type, filter.status, filter.location, filter.tag]);

  const shown = items?.slice(0, effLimit) ?? [];
  const hasMore = (items?.length ?? 0) > effLimit;
  const activeFilters = [filter.material_type, filter.status, filter.location, filter.tag].filter(Boolean).length;

  const loadSample = async () => {
    try {
      const n = await insertSampleData();
      toast(`サンプル資料を ${n} 件登録しました`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  if (total === 0) return <WelcomeCard onSample={loadSample} />;

  return (
    <div className="space-y-3">
      {/* 統合検索バー */}
      <div className="card p-3">
        <div className="relative">
          <IconSearch className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="タイトル・著者・出版者・イベント名・メモ・ISBN などを横断検索"
            className="input py-2.5 pl-10 text-base"
            enterKeyHint="search"
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="input w-auto py-1" value={filter.material_type} onChange={(e) => setParam({ type: e.target.value })}>
            <option value="">すべての種別</option>
            {Object.entries(MATERIAL_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select className="input w-auto py-1" value={filter.status} onChange={(e) => setParam({ status: e.target.value })}>
            <option value="">すべての状態</option>
            {Object.entries(STATUSES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select className="input w-auto max-w-40 py-1" value={filter.location} onChange={(e) => setParam({ loc: e.target.value })}>
            <option value="">すべての配架場所</option>
            {facets?.locations.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select className="input w-auto max-w-40 py-1" value={filter.tag} onChange={(e) => setParam({ tag: e.target.value })}>
            <option value="">すべてのタグ</option>
            {facets?.tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          {activeFilters > 0 && (
            <button className="btn btn-ghost py-1 text-xs" onClick={() => setParam({ type: '', status: '', loc: '', tag: '' })}>
              <IconX width={14} height={14} /> 絞り込み解除
            </button>
          )}
        </div>
      </div>

      {/* ツールバー */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm text-slate-500">
          {loading && !items ? '読み込み中…' : `${shown.length}${hasMore ? '+' : ''} 件`}
          {total !== undefined && <span className="text-slate-400"> / 全 {total} 件</span>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className={`btn py-1 text-xs ${selectMode ? 'border-brand-500 bg-brand-50 text-brand-700' : ''}`} onClick={() => setSelectMode((v) => !v)}>
            {selectMode ? '選択を終了' : '☑ 選択'}
          </button>
          {selectMode && (
            <>
              <button className="btn py-1 text-xs" onClick={() => setSelected(new Set([...selected, ...shown.map((i) => i.id)]))}>
                表示中を全選択
              </button>
              <button className="btn py-1 text-xs" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                解除（{selected.size}）
              </button>
            </>
          )}
          <button className="btn btn-primary py-1 text-xs" onClick={() => setShareOpen(true)} disabled={!total}>
            ⇪ 共有・出力{selected.size > 0 ? `（${selected.size}件選択中）` : ''}
          </button>
          {view !== 'series' && (
            <select className="input w-auto py-1 text-xs" value={filter.sort} onChange={(e) => setParam({ sort: e.target.value })}>
              <option value="updated">更新順</option>
              <option value="title">書名順（五十音）</option>
              <option value="published">出版日順</option>
              <option value="acquired">入手日順</option>
            </select>
          )}
          <div className="flex overflow-hidden rounded-md border border-slate-300 bg-white">
            {(
              [
                ['list', IconList, 'リスト'],
                ['grid', IconGrid, '書影'],
                ['series', IconLayers, 'シリーズ'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                title={label}
                onClick={() => {
                  setParam({ view: v });
                  updateSettings({ defaultView: v });
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 text-xs ${view === v ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                <Icon width={16} height={16} />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {total !== 0 && shown.length === 0 && !loading && <div className="card p-6 text-center text-sm text-slate-500">該当する資料はありません。</div>}

      {view === 'list' && <ListView items={shown} sel={sel} />}
      {view === 'grid' && <GridView items={shown} sel={sel} />}
      {view === 'series' && <SeriesView items={shown} sel={sel} />}

      {hasMore && view !== 'series' && (
        <div className="text-center">
          <button className="btn" onClick={() => setLimit((l) => l + 300)}>
            さらに表示
          </button>
        </div>
      )}

      {shareOpen && (
        <ShareModal
          filter={filter}
          filteredCount={filteredCount ?? shown.length}
          totalCount={total ?? 0}
          selectedIds={[...selected]}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}

/** 蔵書が0件のときの初回画面 */
function WelcomeCard({ onSample }: { onSample: () => void }) {
  const appName = useAppName();
  const big = 'flex flex-col items-center gap-1 rounded-lg border p-4 text-center transition hover:shadow-md';
  return (
    <div className="mx-auto max-w-2xl py-4 sm:py-10">
      <div className="card p-6 sm:p-8">
        <div className="mb-6 text-center">
          <img src="./favicon.svg" alt="" className="mx-auto mb-3 h-14 w-14" />
          <h1 className="text-xl font-bold text-brand-700">{appName} へようこそ</h1>
          <p className="mt-1 text-sm text-slate-500">書籍・学会誌・図録・同人誌をまとめて管理する、あなた専用の蔵書目録です。</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <a href="#/add" className={`${big} border-brand-700 bg-brand-700 text-white hover:bg-brand-600`}>
            <span className="text-2xl">＋</span>
            <span className="font-bold">1冊目を登録</span>
            <span className="text-[11px] text-white/80">バーコード・ISBN・手入力</span>
          </a>
          <button onClick={() => setStorageModalOpen(true)} className={`${big} border-slate-300 bg-white text-slate-700`}>
            <span className="text-2xl">📂</span>
            <span className="font-bold">保存しておいたデータを使う</span>
            <span className="text-[11px] text-slate-500">Googleドライブ・データベースファイルから読み込み</span>
          </button>
          <button onClick={onSample} className={`${big} border-slate-300 bg-white text-slate-700`}>
            <span className="text-2xl">🧪</span>
            <span className="font-bold">サンプルで試す</span>
            <span className="text-[11px] text-slate-500">あとで「データ」から削除できます</span>
          </button>
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">
          🔒 データはこの端末の中（と、あなたが選んだGoogleドライブやファイル）にだけ保存され、開発者には送られません。
          <button className="ml-1 text-brand-600 underline underline-offset-2" onClick={() => setAboutModalOpen(true)}>
            詳しく
          </button>
        </p>
        <p className="mt-2 text-center text-xs">
          <a href="#/help" className="text-brand-600 underline underline-offset-2">
            📖 はじめての方へ：使い方を見る
          </a>
        </p>
        <p className="mt-3 text-center text-[11px] text-slate-400">
          <a href="./privacy.html" className="hover:underline">
            プライバシーポリシー
          </a>
          {' ・ '}
          <a href="./terms.html" className="hover:underline">
            利用規約
          </a>
        </p>
      </div>
    </div>
  );
}

function TypeBadge({ t }: { t: MaterialType }) {
  const color: Record<MaterialType, string> = {
    book: 'bg-slate-100 text-slate-700',
    journal: 'bg-emerald-50 text-emerald-700',
    catalog: 'bg-indigo-50 text-indigo-700',
    doujin: 'bg-rose-50 text-rose-700',
    offprint: 'bg-amber-50 text-amber-700',
    other: 'bg-zinc-100 text-zinc-700',
  };
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${color[t] ?? color.other}`}>{MATERIAL_TYPES[t] ?? t}</span>;
}

function StatusBadge({ s }: { s: ItemStatus }) {
  if (s === 'owned') return null;
  const color: Record<ItemStatus, string> = {
    owned: '',
    lent: 'bg-amber-100 text-amber-800',
    wishlist: 'bg-sky-100 text-sky-800',
    disposed: 'bg-slate-200 text-slate-500 line-through',
  };
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${color[s]}`}>{STATUSES[s]}</span>;
}

function ListView({ items, sel }: { items: ItemSummary[]; sel: Sel }) {
  return (
    <ul className="card divide-y divide-slate-100">
      {items.map((it) => (
        <li key={it.id}>
          <a href={`#/item/${it.id}`} onClick={(e) => sel.on && (e.preventDefault(), sel.toggle(it.id))} className={`flex items-start gap-3 px-3 py-2.5 hover:bg-brand-50 ${sel.on && sel.has(it.id) ? 'bg-brand-50' : ''}`}>
            {sel.on && <Check on={sel.has(it.id)} />}
            <CoverImage itemId={it.id} hasLocal={it.has_local_cover} url={it.cover_url} title={it.title} materialType={it.material_type} className="w-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <TypeBadge t={it.material_type} />
                <StatusBadge s={it.status} />
                <span className="truncate font-semibold text-slate-800">
                  {it.title}
                  {volIssue(it) && it.material_type !== 'journal' ? ` ${volIssue(it)}` : ''}
                </span>
                {it.review && (
                  <span className="shrink-0 text-xs" title="感想・内容メモあり" aria-label="感想・内容メモあり">
                    💬
                  </span>
                )}
              </div>
              {it.subtitle && <div className="truncate text-xs text-slate-500">{it.subtitle}</div>}
              <div className="mt-0.5 truncate text-xs text-slate-500">
                {[it.authors_text, it.publisher, it.published_date, it.material_type === 'journal' ? volIssue(it) : null, it.event_info].filter(Boolean).join(' ／ ')}
              </div>
            </div>
            <div className="hidden shrink-0 text-right text-xs text-slate-400 sm:block">
              <div>{it.location}</div>
              <div>{it.acquired_date}</div>
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}

function GridView({ items, sel }: { items: ItemSummary[]; sel: Sel }) {
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
      {items.map((it) => (
        <a key={it.id} href={`#/item/${it.id}`} onClick={(e) => sel.on && (e.preventDefault(), sel.toggle(it.id))} className="group relative">
          {sel.on && (
            <span className="absolute top-1 left-1 z-10">
              <Check on={sel.has(it.id)} />
            </span>
          )}
          <CoverImage itemId={it.id} hasLocal={it.has_local_cover} url={it.cover_url} title={it.title} materialType={it.material_type} className="w-full transition group-hover:shadow-md group-hover:ring-2 group-hover:ring-brand-500" />
          <div className="mt-1 line-clamp-2 text-xs font-medium text-slate-700">
            {it.title} {it.material_type !== 'journal' && volIssue(it)}
          </div>
          <div className="truncate text-[10px] text-slate-400">{it.authors_text || it.publisher}</div>
        </a>
      ))}
    </div>
  );
}

interface Group {
  key: string;
  items: ItemSummary[];
  publisher: string | null;
}

function SeriesView({ items, sel }: { items: ItemSummary[]; sel: Sel }) {
  const { groups, singles } = useMemo(() => {
    const map = new Map<string, Group>();
    const singles: ItemSummary[] = [];
    for (const it of items) {
      const key = it.series_title || (it.material_type === 'journal' ? it.title.replace(/\s*[\d０-９]+.*$/, '') || it.title : null);
      if (!key) {
        singles.push(it);
        continue;
      }
      if (!map.has(key)) map.set(key, { key, items: [], publisher: it.publisher });
      map.get(key)!.items.push(it);
    }
    const groups = [...map.values()].map((g) => ({ ...g, items: [...g.items].sort(compareVolIssue) }));
    groups.sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key, 'ja'));
    return { groups, singles };
  }, [items]);

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <section key={g.key} className="card p-3">
          <div className="mb-2 flex items-baseline gap-2">
            <h3 className="font-bold text-brand-700">{g.key}</h3>
            <span className="text-xs text-slate-500">{g.publisher}</span>
            <span className="ml-auto text-xs text-slate-400">{g.items.length} 冊</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {g.items.map((it) => (
              <a
                key={it.id}
                href={`#/item/${it.id}`}
                onClick={(e) => sel.on && (e.preventDefault(), sel.toggle(it.id))}
                title={[it.title, it.subtitle].filter(Boolean).join(' ')}
                className={`rounded border px-2 py-1 text-xs hover:border-brand-500 hover:bg-brand-50 ${sel.on && sel.has(it.id) ? 'ring-2 ring-brand-500 ' : ''}${it.status === 'wishlist' ? 'border-dashed border-sky-300 text-sky-700' : it.status === 'lent' ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}
              >
                <span className="font-semibold">{volIssue(it) || it.title}</span>
                {it.published_date && <span className="ml-1 text-[10px] text-slate-400">{it.published_date}</span>}
              </a>
            ))}
          </div>
        </section>
      ))}
      {singles.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-500">シリーズに属さない資料（{singles.length}）</h3>
          <ListView items={singles} sel={sel} />
        </section>
      )}
    </div>
  );
}
