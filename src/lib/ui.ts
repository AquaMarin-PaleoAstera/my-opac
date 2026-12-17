/** アプリ全体のモーダル開閉状態（ヘッダーのバッジ等、離れた場所から開くため） */
import { useSyncExternalStore } from 'react';

function createFlag() {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    set(v: boolean) {
      value = v;
      listeners.forEach((l) => l());
    },
    use(): boolean {
      return useSyncExternalStore(
        (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => value,
      );
    },
  };
}

const storage = createFlag();
const about = createFlag();

export const setStorageModalOpen = storage.set;
export const useStorageModalOpen = storage.use;
export const setAboutModalOpen = about.set;
export const useAboutModalOpen = about.use;
