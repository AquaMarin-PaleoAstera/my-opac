/** Service Worker の更新検知：新バージョン公開時に「更新」トーストを出す */
import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { toast } from '../lib/hooks';

/** 開いたままの利用者にも届くよう、定期的に更新を確認する間隔 */
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      setInterval(() => {
        if (navigator.onLine && reg.installing === null) void reg.update().catch(() => undefined);
      }, CHECK_INTERVAL_MS);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    toast('オフラインでも使えるようになりました', 'success');
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh) return null;
  return (
    <div role="status" className="pointer-events-auto flex max-w-md items-center gap-3 rounded-md bg-brand-900 px-4 py-2.5 text-sm text-white shadow-lg">
      <span>新しいバージョンが利用可能です</span>
      <button className="rounded bg-white px-3 py-1 text-xs font-bold text-brand-900 hover:bg-brand-50" onClick={() => void updateServiceWorker(true)}>
        更新
      </button>
      <button className="text-xs text-slate-300 hover:text-white" onClick={() => setNeedRefresh(false)} aria-label="あとで">
        あとで
      </button>
    </div>
  );
}
