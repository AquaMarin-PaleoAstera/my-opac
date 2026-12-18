import { useEffect, useState } from 'react';
import { findReadingLogByIsbn, getReadingLog, saveReadingLog } from '../db/readingRepo';
import { applyCandidateToLog, draftFromLog, emptyLogDraft } from '../lib/reading';
import { navigate } from '../lib/router';
import { toast } from '../lib/hooks';
import { ReadingForm } from '../components/ReadingForm';
import { BibLookup } from '../components/BibLookup';
import { IconChevronLeft } from '../components/Icons';
import type { ReadingLog, ReadingLogDraft } from '../types';

/** 読書記録の追加（id なし）・編集 */
export function ReadingEditPage({ id }: { id?: string }) {
  const [log, setLog] = useState<ReadingLog | null | undefined>(id ? undefined : null);
  const [draft, setDraft] = useState<ReadingLogDraft | null>(() => (id ? null : emptyLogDraft()));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    getReadingLog(id).then((l) => {
      setLog(l);
      if (l) setDraft(draftFromLog(l));
    });
  }, [id]);

  if (id && log === undefined) return <div className="p-6 text-slate-500">読み込み中…</div>;
  if (!draft || (id && !log)) return <div className="card p-6">読書記録が見つかりません。</div>;

  const save = async () => {
    setSaving(true);
    try {
      let toSave = draft;
      if (log) {
        // フォームで触っていない感想・評価は、保存直前の最新値を使う（詳細画面でのクイック編集を上書きしない）
        const latest = await getReadingLog(log.id);
        if (latest) {
          if ((draft.review ?? '') === (log.review ?? '')) toSave = { ...toSave, review: latest.review };
          if (draft.rating === log.rating) toSave = { ...toSave, rating: latest.rating };
        }
      } else if (draft.isbn) {
        const prev = await findReadingLogByIsbn(draft.isbn);
        if (prev.length) toast(`この本は以前にも記録があります（${prev.length}件）。再読として登録します`);
      }
      const newId = await saveReadingLog(toSave);
      toast(log ? '保存しました' : `「${toSave.title}」を読書記録に追加しました`, 'success');
      navigate(`/reading/${newId}`, { replace: true });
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
        <h1 className="truncate text-lg font-bold text-brand-700">{log ? `編集：${log.title}` : '読書記録を追加'}</h1>
      </div>
      {!log && <p className="text-xs text-slate-500">図書館や研究室などで借りて読んだ本を記録します。蔵書とは別に保存され、蔵書の冊数や購入金額の統計には含まれません。</p>}
      <div className="card space-y-4 p-3 sm:p-5">
        <BibLookup defaultOpen={!log} onPick={(c) => setDraft((d) => (d ? applyCandidateToLog(d, c) : d))} />
        <ReadingForm
          value={draft}
          onChange={setDraft}
          onSubmit={save}
          saving={saving}
          submitLabel={log ? '保存' : '記録する'}
          existing={log ? { id: log.id, has_local_cover: log.has_local_cover } : undefined}
        />
      </div>
    </div>
  );
}
