import type { ReactNode } from 'react';
import { IconBooks, IconDatabase, IconHelp, IconPlus, IconReading } from './Icons';
import { StorageBadge, StorageModal } from './StorageModal';
import { AboutModal } from './AboutModal';
import { UpdatePrompt } from './UpdatePrompt';
import { useToasts } from '../lib/hooks';
import { useAppName } from '../lib/appName';
import { setAboutModalOpen } from '../lib/ui';

const NAV = [
  { href: '/', label: '蔵書', long: '蔵書一覧・検索', icon: IconBooks, match: (p: string) => p === '/' || p.startsWith('/?') || p.startsWith('/item') },
  { href: '/add', label: '登録', long: 'クイック登録', icon: IconPlus, match: (p: string) => p.startsWith('/add') },
  { href: '/reading', label: '読書記録', long: '読書記録', icon: IconReading, match: (p: string) => p.startsWith('/reading') },
  { href: '/data', label: 'データ', long: 'データ管理・設定', icon: IconDatabase, match: (p: string) => p.startsWith('/data') },
  { href: '/help', label: '使い方', long: '使い方', icon: IconHelp, match: (p: string) => p.startsWith('/help') },
];

export function Layout({ path, warning, children }: { path: string; warning?: string; children: ReactNode }) {
  const toasts = useToasts();
  const appName = useAppName();

  return (
    <div className="px-safe flex min-h-dvh">
      {/* PC: サイドバー */}
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-slate-200 bg-brand-900 text-slate-100 md:flex">
        <a href="#/" className="flex items-center gap-2 px-5 py-5">
          <img src="./favicon.svg" alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <div className="truncate text-base leading-tight font-bold" title={appName}>
              {appName}
            </div>
            <div className="text-[10px] text-slate-400">個人用蔵書目録</div>
          </div>
        </a>
        <nav className="flex flex-col gap-1 px-3">
          {NAV.map((n) => (
            <a
              key={n.href}
              href={'#' + n.href}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm ${n.match(path) ? 'bg-white/15 font-semibold text-white' : 'text-slate-300 hover:bg-white/10'}`}
            >
              <n.icon />
              {n.long}
            </a>
          ))}
        </nav>
        <div className="mt-auto space-y-1 p-4 text-[11px]">
          <button className="text-slate-300 underline-offset-2 hover:underline" onClick={() => setAboutModalOpen(true)}>
            このアプリについて・プライバシー
          </button>
          <div className="text-slate-500">データは開発者に送信されません</div>
          <div className="flex gap-2 text-slate-400">
            <a href="./privacy.html" className="hover:underline">プライバシーポリシー</a>
            <a href="./terms.html" className="hover:underline">利用規約</a>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* スマホ: ヘッダー（ノッチ領域を避ける） */}
        <header className="pt-safe sticky top-0 z-20 bg-brand-900 text-white md:hidden">
          <div className="flex items-center gap-2 px-4 py-2.5">
            <img src="./favicon.svg" alt="" className="h-6 w-6 shrink-0" />
            <a href="#/" className="truncate font-bold">
              {appName}
            </a>
            <button
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm text-slate-300 hover:bg-white/10"
              onClick={() => setAboutModalOpen(true)}
              aria-label="このアプリについて・プライバシー"
            >
              ⓘ
            </button>
            <StorageBadge className="ml-auto min-w-0" />
          </div>
        </header>
        <div className="sticky top-0 z-20 hidden items-center justify-end border-b border-slate-200 bg-white/90 px-6 py-2 backdrop-blur md:flex">
          <StorageBadge />
        </div>
        {warning && <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">⚠ {warning}</div>}
        <main className="main-pad mx-auto w-full max-w-6xl flex-1 px-3 pt-4 sm:px-6">{children}</main>
      </div>

      <StorageModal />
      <AboutModal />

      {/* スマホ: 下部タブ（ホームバー領域を避ける） */}
      <nav className="pb-safe px-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden">
        {NAV.map((n) => {
          const active = n.match(path);
          return (
            <a
              key={n.href}
              href={'#' + n.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center gap-0.5 px-0.5 pt-1.5 pb-1.5 text-[10.5px] leading-tight whitespace-nowrap ${active ? 'font-bold text-brand-700' : 'text-slate-500'}`}
            >
              <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${active ? 'bg-brand-100' : ''}`}>
                <n.icon width={20} height={20} />
              </span>
              {n.label}
            </a>
          );
        })}
      </nav>

      <div className="toast-area pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4">
        <UpdatePrompt />
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto max-w-md rounded-md px-4 py-2 text-sm text-white shadow-lg ${t.kind === 'error' ? 'bg-red-700' : t.kind === 'success' ? 'bg-emerald-700' : 'bg-slate-800'}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
