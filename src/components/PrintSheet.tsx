/** 印刷・PDF保存用のA4レイアウト（画面プレビューと印刷で共用） */
import { CoverImage } from './CoverImage';
import { creditText, defaultListTitle, type FieldDef, type ShareRow } from '../lib/share/fields';

export type SheetLayout = 'table' | 'catalog';

interface Props {
  rows: ShareRow[];
  fields: FieldDef[];
  layout: SheetLayout;
  title: string;
  note: string;
}

export function PrintSheet({ rows, fields, layout, title, note }: Props) {
  return (
    <div className="ps-root">
      <header className="ps-head">
        <h1>{title.trim() || defaultListTitle()}</h1>
        {note.trim() && <p>{note.trim()}</p>}
        <p className="ps-meta">
          {rows.length} 冊 ／ {creditText()}
        </p>
      </header>
      {layout === 'table' ? <Table rows={rows} fields={fields} /> : <Catalog rows={rows} fields={fields} />}
    </div>
  );
}

function Table({ rows, fields }: { rows: ShareRow[]; fields: FieldDef[] }) {
  return (
    <table className="ps-table">
      <thead>
        <tr>
          <th className="ps-no">#</th>
          {fields.map((f) => (
            <th key={f.key}>{f.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.raw.id}>
            <td className="ps-no">{i + 1}</td>
            {fields.map((f) => (
              <td key={f.key}>{f.get(r)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CORE = new Set(['title', 'subtitle', 'authors', 'publisher', 'published_date', 'series', 'volume']);

function Catalog({ rows, fields }: { rows: ShareRow[]; fields: FieldDef[] }) {
  const has = (k: string) => fields.some((f) => f.key === k);
  const extras = fields.filter((f) => !CORE.has(f.key));
  return (
    <div className="ps-catalog">
      {rows.map((r) => {
        const get = (k: string) => fields.find((f) => f.key === k)?.get(r) ?? '';
        const meta = ['publisher', 'published_date', 'series', 'volume'].filter(has).map(get).filter(Boolean).join(' ／ ');
        return (
          <article key={r.raw.id} className="ps-card">
            <CoverImage itemId={r.raw.id} hasLocal={r.raw.has_local_cover} url={r.raw.cover_url} title={r.raw.title} materialType={r.raw.material_type} className="ps-cover" eager />
            <div className="ps-body">
              <div className="ps-title">{r.raw.title}</div>
              {has('subtitle') && r.raw.subtitle && <div className="ps-sub">{r.raw.subtitle}</div>}
              {has('authors') && get('authors') && <div className="ps-auth">{get('authors')}</div>}
              {meta && <div className="ps-line">{meta}</div>}
              {extras.map((f) => {
                const v = f.get(r);
                return v ? (
                  <div key={f.key} className="ps-line">
                    <b>{f.label}</b>：{v}
                  </div>
                ) : null;
              })}
            </div>
          </article>
        );
      })}
    </div>
  );
}
