import type { ReactNode } from 'react';
import { deleteItem, getItem, sameAuthorItems, sameSeriesItems, updateItemNotes, updateItemReview } from '../db/repo';
import { useDbQuery, toast } from '../lib/hooks';
import { navigate } from '../lib/router';
import { ACQUISITION_TYPES, MATERIAL_TYPES, STATUSES, type AcquisitionType } from '../types';
import { CoverImage } from '../components/CoverImage';
import { IconChevronLeft, IconExternal, IconTrash } from '../components/Icons';
import { displayIdentifier, externalLinks, volIssue, yen } from '../lib/format';
import { parseCustom } from '../lib/draft';
import { QuickNote } from '../components/QuickNote';

export function DetailPage({ id }: { id: string }) {
  const { data: item, loading } = useDbQuery(() => getItem(id), [id]);
  const { data: series } = useDbQuery(async () => (item ? sameSeriesItems(item) : []), [item]);
  const { data: byAuthor } = useDbQuery(() => sameAuthorItems(id), [id]);

  if (loading && !item) return <div className="p-6 text-slate-500">読み込み中…</div>;
  if (!item) {
    return (
      <div className="card p-6 text-center">
        <p className="mb-3">資料が見つかりません。</p>
        <a className="btn" href="#/">
          一覧へ戻る
        </a>
      </div>
    );
  }

  const remove = async () => {
    if (!confirm(`「${item.title}」を削除しますか？この操作は取り消せません。`)) return;
    await deleteItem(item.id);
    toast('削除しました', 'success');
    navigate('/');
  };

  const links = externalLinks(item.identifiers);
  const custom = parseCustom(item.custom_json);
  const vi = volIssue(item);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button className="btn btn-ghost px-2" onClick={() => history.back()}>
          <IconChevronLeft /> 戻る
        </button>
        <div className="ml-auto flex gap-2">
          <a className="btn btn-primary" href={`#/item/${item.id}/edit`}>
            編集
          </a>
          <button className="btn btn-danger" onClick={remove}>
            <IconTrash width={16} height={16} /> 削除
          </button>
        </div>
      </div>

      <div className="card p-4 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row">
          <CoverImage itemId={item.id} hasLocal={item.has_local_cover} url={item.cover_url} title={item.title} materialType={item.material_type} className="w-36 shrink-0 self-center sm:self-start" />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap gap-1.5">
              <span className="chip">{MATERIAL_TYPES[item.material_type]}</span>
              <span className={`chip ${item.status === 'lent' ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}>{STATUSES[item.status]}</span>
              {item.location && <span className="chip">📍 {item.location}</span>}
            </div>
            {item.title_kana && <div className="text-xs text-slate-400">{item.title_kana}</div>}
            <h1 className="text-xl font-bold text-slate-900">
              {item.title}
              {vi && item.material_type !== 'journal' && <span className="ml-2 text-base font-normal text-slate-600">{vi}</span>}
            </h1>
            {item.subtitle && <div className="text-slate-600">{item.subtitle}</div>}
            {item.authors.length > 0 && (
              <div className="mt-1 text-sm text-slate-700">
                {item.authors.map((a, i) => (
                  <span key={i}>
                    {i > 0 && '、'}
                    <a className="hover:underline" href={`#/?q=${encodeURIComponent(a.name)}`}>
                      {a.name}
                    </a>
                    <span className="text-slate-400">（{a.role}）</span>
                  </span>
                ))}
              </div>
            )}
            {item.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {item.tags.map((t) => (
                  <a key={t} href={`#/?tag=${encodeURIComponent(t)}`} className="chip bg-brand-50 text-brand-700 hover:bg-brand-100">
                    #{t}
                  </a>
                ))}
              </div>
            )}

            <dl className="mt-4 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <Row label="出版者">{item.publisher}</Row>
              <Row label="出版日">{item.published_date}</Row>
              <Row label="シリーズ・誌名">
                {item.series_title && (
                  <a className="text-brand-600 hover:underline" href={`#/?q=${encodeURIComponent(item.series_title)}&view=series`}>
                    {item.series_title}
                  </a>
                )}
              </Row>
              <Row label="巻号">{vi}</Row>
              <Row label="イベント・会期">{item.event_info}</Row>
              <Row label="版">{item.edition}</Row>
              <Row label="形態">{item.extent}</Row>
              <Row label="言語">{item.language}</Row>
              <Row label="NDC">{item.ndc}</Row>
              <Row label="識別子">
                {item.identifiers.length > 0 && (
                  <span className="flex flex-wrap gap-x-3 font-mono text-xs">
                    {item.identifiers.map((x, i) => (
                      <span key={i}>
                        <span className="text-slate-400">{x.id_type}</span> {displayIdentifier(x)}
                      </span>
                    ))}
                  </span>
                )}
              </Row>
            </dl>
          </div>
        </div>
      </div>

      {/* 「編集」を開かずに、その場で書ける2つのメモ欄 */}
      <div className="grid gap-4 md:grid-cols-2">
        <QuickNote
          title="感想・内容メモ"
          hint="感想・要約・参考になった章やページ・引用したい記述など"
          value={item.review}
          emptyText="感想や内容メモはまだありません。"
          addLabel="感想を入力"
          editLabel="感想を編集"
          placeholder={'例：\n・第3章の〇〇の説明がわかりやすい（p.120〜）\n・「引用したい一文」p.45'}
          rows={8}
          onSave={(v) => updateItemReview(item.id, v)}
        />
        <QuickNote
          title="メモ（管理メモ）"
          hint="購入時の状況・本の状態（書き込み・帯なし等）・保管や貸出の補足など"
          value={item.notes}
          emptyText="管理メモはまだありません。"
          addLabel="メモを入力"
          editLabel="メモを編集"
          placeholder="例：帯なし・初版・2刷。○○書店のフェアで購入"
          rows={4}
          onSave={(v) => updateItemNotes(item.id, v)}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-4">
          <h2 className="section-title">入手・所蔵</h2>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <Row label="入手区分">{item.acquisition_type ? ACQUISITION_TYPES[item.acquisition_type as AcquisitionType] ?? item.acquisition_type : null}</Row>
            <Row label="入手日">{item.acquired_date}</Row>
            <Row label="入手先">{item.acquired_from}</Row>
            <Row label="支払金額">{item.price !== null ? yen(item.price, item.currency ?? 'JPY') : null}</Row>
            <Row label="定価">{item.list_price !== null ? yen(item.list_price, item.currency ?? 'JPY') : null}</Row>
            <Row label="配架場所">{item.location}</Row>
            <Row label="貸出先">{item.lent_to}</Row>
          </dl>
          {custom.length > 0 && (
            <>
              <h3 className="mt-4 mb-1 text-xs font-bold text-slate-500">カスタム項目</h3>
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
                {custom.map(([k, v]) => (
                  <Row key={k} label={k}>
                    {v}
                  </Row>
                ))}
              </dl>
            </>
          )}
          <p className="mt-3 text-[10px] text-slate-400">
            登録 {item.created_at.slice(0, 16).replace('T', ' ')} ／ 更新 {item.updated_at.slice(0, 16).replace('T', ' ')}
          </p>
        </div>

        <div className="card p-4">
          <h2 className="section-title">外部リンク</h2>
          {links.length === 0 ? (
            <p className="text-sm text-slate-400">ISBN / NCID / NDL / ISSN / DOI を登録すると外部サイトへのリンクが表示されます。</p>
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
        </div>
      </div>

      {series && series.length > 0 && (
        <div className="card p-4">
          <h2 className="section-title">同じシリーズ・誌名の所蔵（{series.length}）</h2>
          <div className="flex flex-wrap gap-1.5">
            {series.map((s) => (
              <a key={s.id} href={`#/item/${s.id}`} className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs hover:border-brand-500 hover:bg-brand-50">
                <span className="font-semibold">{volIssue(s) || s.title}</span>
                {s.subtitle && <span className="ml-1 text-slate-500">{s.subtitle}</span>}
              </a>
            ))}
          </div>
        </div>
      )}

      {byAuthor && byAuthor.length > 0 && (
        <div className="card p-4">
          <h2 className="section-title">同じ著者の所蔵（{byAuthor.length}）</h2>
          <ul className="space-y-1 text-sm">
            {byAuthor.map((s) => (
              <li key={s.id + s.via_author}>
                <a href={`#/item/${s.id}`} className="hover:underline">
                  <span className="text-xs text-slate-400">[{s.via_author}]</span> {s.title} {volIssue(s)}
                  <span className="ml-1 text-xs text-slate-400">{s.published_date}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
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
