import { useEffect, useState } from 'react';
import { initDb, isDirty, type InitResult } from './db/client';
import { matchRoute, useHashPath } from './lib/router';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { AddPage } from './pages/AddPage';
import { DetailPage } from './pages/DetailPage';
import { EditPage } from './pages/EditPage';
import { DataPage } from './pages/DataPage';
import { currentFileName, initAutoSave, restoreHandle } from './lib/fileAccess';
import { useDocumentTitleSync } from './lib/appName';
import { initDriveSync } from './lib/gdrive';
import { HelpPage } from './pages/HelpPage';
import { ReadingListPage } from './pages/ReadingListPage';
import { ReadingDetailPage } from './pages/ReadingDetailPage';
import { ReadingEditPage } from './pages/ReadingEditPage';

export default function App() {
  const [init, setInit] = useState<InitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = useHashPath();
  useDocumentTitleSync();

  useEffect(() => {
    initDb()
      .then((r) => {
        setInit(r);
        initDriveSync();
      })
      .catch((e: Error) => setError(e.message));
    void restoreHandle();
    initAutoSave();
    // ブラウザの容量が足りなくなっても、このサイトのデータを勝手に消さないよう依頼する（対応ブラウザのみ）
    void navigator.storage?.persist?.().catch(() => {});
  }, []);

  // 外部ファイルを開いていて未保存の変更があるときは離脱前に警告（ブラウザ内DBには常に自動保存済み）
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty() && currentFileName()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (error) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <h1 className="mb-2 text-lg font-bold text-red-700">データベースを初期化できませんでした</h1>
        <p className="text-sm text-slate-600">{error}</p>
      </div>
    );
  }
  if (!init) {
    return (
      <div className="flex h-dvh items-center justify-center text-slate-500">
        <div className="animate-pulse">データベースを準備しています…</div>
      </div>
    );
  }

  let page;
  let m: Record<string, string> | null;
  if ((m = matchRoute('/item/:id/edit', path))) page = <EditPage id={m.id} />;
  else if ((m = matchRoute('/item/:id', path))) page = <DetailPage id={m.id} />;
  else if (matchRoute('/add', path)) page = <AddPage path={path} />;
  else if (matchRoute('/reading/new', path)) page = <ReadingEditPage key="new" />;
  else if ((m = matchRoute('/reading/:id/edit', path))) page = <ReadingEditPage key={m.id} id={m.id} />;
  else if ((m = matchRoute('/reading/:id', path))) page = <ReadingDetailPage id={m.id} />;
  else if (matchRoute('/reading', path)) page = <ReadingListPage path={path} />;
  else if (matchRoute('/data', path)) page = <DataPage init={init} />;
  else if (matchRoute('/help', path)) page = <HelpPage path={path} />;
  else page = <HomePage path={path} />;

  return (
    <Layout path={path} warning={init.warning}>
      {page}
    </Layout>
  );
}
