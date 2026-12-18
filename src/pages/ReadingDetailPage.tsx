import { useState, type ReactNode } from 'react';
import { deleteReadingLog, getReadingLog, markReadingReturned, updateReadingRating, updateReadingReview } from '../db/readingRepo';
import { findByIdentifier, saveItem } from '../db/repo';
import { useDbQuery, toast } from '../lib/hooks';
import { navigate } from '../lib/router';
import { MATERIAL_TYPES } from '../types';
import { CoverImage } from '../components/CoverImage';
import { QuickNote } from '../components/QuickNote';
import { StarRating } from '../components/ReadingForm';
import { IconChevronLeft, IconExternal, IconTrash } from '../components/Icons';
import { externalLinks, todayIso, volIssue } from '../lib/format';
import { borrowDays, dueInfo, logIdentifiers, logToItemDraft, periodText } from '../lib/reading';
import { ReadingStatusBadge, DueBadge } from './ReadingListPage';

export function ReadingDetailPage({ id }: { id: string }) {
  const { data: log, loading } = useDbQuery(() => getReadingLog(id), [id]);
  const [withReview, setWithReview] = useState(true);
  const [copying, setCopying] = useState(false);

  if (loading && !log) return <div className="p-6 text-slate-500">読み込み中…</div>;
  if (!log) {
    return (
      <div className="card p-6 text-center">
        <p className="mb-3">読書記録が見つかりません。</p>
        <a className="btn" href="#/reading">
          読書記録の一覧へ
        </a>
      </div>
    );
  }

  const remove = async () => {
    if (!confirm(`読書記録「${log.title}」を削除しますか？この操作は取り消せません。`)) return;
    await deleteReadingLog(log.id);
    toast('削除しました', 'success');
    navigate('/reading');
  };

  const returned = async () => {
    await markReadingReturned(log.id, todayIso());
    toast('返却・読了にしました（返却日：今日）', 'success');
  };

  const copyToItems = async () => {
    setCopying(true);
    try {
      if (log.isbn) {
        const dup = await findByIdentifier('ISBN', log.isbn);
        if (dup.length && !confirm(`この本は既に蔵書に登録されています（${dup[0].title}）。もう1件登録しますか？`)) return;
      }
      const draft = await logToItemDraft(log, withReview);
      const itemId = await saveItem(draft);
      toast('蔵書に登録しました。入手日・金額などは「編集」から追加できます', 'success');
      navigate(`/item/${itemId}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setCopying(false);
    }
  };

  const due = dueInfo(log);
  const days = borrowDays(log);
  const links = externalLinks(logIdentifiers(log));
  const vi = volIssue(log);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost px-2" onClick={() => history.back()}>
          <IconChevronLeft /> 戻る
        </button>
        <div className="ml-auto flex flex-wrap gap-2">
          {log.reading_status === 'borrowing' && (
            <button className="btn border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" onClick={() => void returned()}>
              ✓ 返却・読了にする
            </button>
          )}
          <a className="btn btn-primary" href={`#/reading/${log.id}/edit`}>
            編集
          </a>
          <button className="btn btn-danger" onClick={() => void remove()}>
            <IconTrash width={16} height={16} /> 削除
          </button>
        </div>
      </div>

      {due && <DueBadge info={due} large />}

      <div className="card p-4 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row">
          <CoverImage itemId={log.id} source="log" hasLocal={log.has_local_cover} url={log.cover_url} title={log.title} materialType={log.material_type} className="w-32 shrink-0 self-center sm:self-start" />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap gap-1.5">
              <ReadingStatusBadge s={log.reading_status} />
              <span className="chip">{MATERIAL_TYPES[log.material_type]}</span>
              {log.library_name && <span className="chip border-sky-200 bg-sky-50 text-sky-800">🏛 {log.library_name}</span>}
            </div>
            {log.title_kana && <div className="text-xs text-slate-400">{log.title_kana}</div>}
            <h1 className="text-xl font-bold text-slate-900">
              {log.title}
              {vi && <span className="ml-2 text-base font-normal text-slate-600">{vi}</span>}
            </h1>
            {log.subtitle && <div className="text-slate-600">{log.subtitle}</div>}
            {log.authors && <div className="mt-1 text-sm text-slate-700">{log.authors}</div>}
            {log.rating ? (
              <div className="mt-1">
                <StarRating value={log.rating} size="md" />
              </div>
            ) : null}
            {log.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {log.tags.map((t) => (
                  <a key={t} href={`#/reading?q=${encodeURIComponent(t)}`} className="chip bg-brand-50 text-brand-700 hover:bg-brand-100">
                    #{t}
                  </a>
                ))}
              </div>
            )}
            <dl className="mt-4 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <Row label="出版者">{log.publisher}</Row>
              <Row label="出版日">{log.published_date}</Row>
              <Row label="シリーズ・誌名">{log.series_title}</Row>
              <Row label="ISBN">{log.isbn && <span className="font-mono">{log.isbn}</span>}</Row>
              <Row label="ISSN">{log.issn && <span className="font-mono">{log.issn}</span>}</Row>
              <Row label="NCID">{log.ncid && <span className="font-mono">{log.ncid}</span>}</Row>
              <Row label="NDL書誌ID">{log.ndl_id && <span className="font-mono">{log.ndl_id}</span>}</Row>
              <Row label="その他ID">{log.other_id && <span className="font-mono">{log.other_id}</span>}</Row>
            </dl>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4">
          <h2 className="section-title">借用・読書の記録</h2>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <Row label="収蔵館・場所">{log.library_name}</Row>
            <Row label="請求記号">{log.call_number}</Row>
            <Row label="期間">
              {periodText(log)}
              {days && <span className="ml-1 text-xs text-slate-500">（約{days}日間）</span>}
            </Row>
            <Row label="返却期限">{log.due_date}</Row>
          </dl>
          <p className="mt-3 text-[10px] text-slate-400">
            登録 {log.created_at.slice(0, 16).replace('T', ' ')} ／ 更新 {log.updated_at.slice(0, 16).replace('T', ' ')}
          </p>
        </section>

        <section className="card p-4">
          <h2 className="section-title">外部リンク</h2>
          {links.length === 0 ? (
            <p className="text-sm text-slate-400">ISBN / NCID / NDL / ISSN / DOI を入れると、外部サイトへのリンクが表示されます。</p>
          ) : (
            <ul className="space-y-1.5">
              {links.map((l, i) => (
                <li key={i}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-brand-600 hover:underline">
                    <IconExternal /> {l.label}
                    {l.note && <span className="font-mono text-xs text-slate-400">{l.note}</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <QuickNote
        title="感想・評価"
        hint="「編集」を開かなくても、ここで直接書き足せます"
        value={log.review}
        emptyText="感想はまだありません。"
        addLabel="感想を入力"
        editLabel="感想を編集"
        placeholder={'例：\n・第2章の〇〇が参考になった（p.58〜）\n・「引用したい一文」p.102'}
        rows={10}
        onSave={(v) => updateReadingReview(log.id, v)}
        top={
          <div className="mb-3">
            <StarRating
              value={log.rating}
              onChange={(v) =>
                void updateReadingRating(log.id, v).then(
                  () => toast(v ? `評価を ${v} にしました` : '評価を解除しました', 'success'),
                  (e: Error) => toast(e.message, 'error'),
                )
              }
            />
          </div>
        }
      />

      <section className="card p-4">
        <h2 className="section-title">蔵書へコピー登録する</h2>
        <p className="mb-2 text-sm text-slate-600">借りて気に入った本を購入したときなどに、書誌情報と表紙を引き継いで蔵書に登録します。この読書記録はそのまま残ります。</p>
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={withReview} onChange={(e) => setWithReview(e.target.checked)} />
          感想・内容メモも引き継ぐ（蔵書の「感想・内容メモ」にコピー）
        </label>
        <button className="btn" onClick={() => void copyToItems()} disabled={copying}>
          {copying ? '登録中…' : '📚 蔵書へコピー登録する'}
        </button>
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '' || children === false) return null;
  return (
    <>
      <dt className="text-xs leading-5 text-slate-500">{label}</dt>
      <dd className="break-words text-slate-800">{children}</dd>
    </>
  );
}
