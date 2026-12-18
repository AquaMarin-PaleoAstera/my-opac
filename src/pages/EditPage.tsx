import { useEffect, useState } from 'react';
import { getItem, saveItem } from '../db/repo';
import { draftFromItem } from '../lib/draft';
import { navigate } from '../lib/router';
import { toast } from '../lib/hooks';
import { ItemForm } from '../components/ItemForm';
import { IconChevronLeft } from '../components/Icons';
import { lookup } from '../api';
import { applyCandidate } from '../lib/draft';
import type { ItemDraft, ItemFull } from '../types';

export function EditPage({ id }: { id: string }) {
  const [item, setItem] = useState<ItemFull | null | undefined>(undefined);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    getItem(id).then((it) => {
      setItem(it);
      if (it) setDraft(draftFromItem(it));
    });
  }, [id]);

  if (item === undefined) return <div className="p-6 text-slate-500">読み込み中…</div>;
  if (!item || !draft) return <div className="card p-6">資料が見つかりません。</div>;

  const isbn = draft.identifiers.find((i) => i.id_type === 'ISBN')?.id_value;

  const refetch = async () => {
    if (!isbn) return;
    setFetching(true);
    try {
      const res = await lookup({ kind: 'isbn', value: isbn });
      if (res.candidates[0]) {
        setDraft(applyCandidate(draft, res.candidates[0]));
        toast(`${res.candidates[0].source} の書誌で上書きしました（保存するまで反映されません）`);
      } else toast('書誌データが見つかりませんでした', 'error');
    } finally {
      setFetching(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      // フォームでメモ欄を触っていないときは、保存直前の最新値を使う
      // （詳細画面のクイック編集や同期で更新されたメモを、開いた時点の古い値で上書きしないため）。
      // 感想・内容メモ（review）は saveItem の更新対象外なので常に保持される。
      let toSave = draft;
      if ((draft.notes ?? '') === (item.notes ?? '')) {
        const latest = await getItem(id);
        if (latest) toSave = { ...draft, notes: latest.notes };
      }
      await saveItem(toSave);
      toast('保存しました', 'success');
      navigate(`/item/${id}`, { replace: true });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button className="btn btn-ghost px-2" onClick={() => history.back()}>
          <IconChevronLeft /> 戻る
        </button>
        <h1 className="truncate text-lg font-bold text-brand-700">編集：{item.title}</h1>
      </div>
      <div className="card p-3 sm:p-5">
        <ItemForm
          value={draft}
          onChange={setDraft}
          onSubmit={save}
          saving={saving}
          existing={{ id: item.id, has_local_cover: item.has_local_cover }}
          footerExtra={
            isbn ? (
              <button type="button" className="btn" onClick={refetch} disabled={fetching}>
                {fetching ? '取得中…' : 'ISBNから書誌を再取得'}
              </button>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
