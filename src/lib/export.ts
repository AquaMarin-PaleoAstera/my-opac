/** CSV / JSON エクスポート */
import { exportAllRows, type ExportRow } from '../db/repo';
import { downloadBlob } from './fileAccess';
import type { Identifier, ItemAuthor } from '../types';
import { APP_VERSION, appSlug, getAppName } from './appName';

function parseArr<T>(s: string | null): T[] {
  if (!s) return [];
  try {
    return JSON.parse(s) as T[];
  } catch {
    return [];
  }
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function structured(r: ExportRow) {
  const { authors_json, identifiers_json, tags_json, custom_json, ...rest } = r;
  let custom: unknown = {};
  try {
    custom = JSON.parse(custom_json || '{}');
  } catch {
    custom = custom_json;
  }
  return {
    ...rest,
    custom,
    authors: parseArr<ItemAuthor>(authors_json),
    identifiers: parseArr<Identifier>(identifiers_json),
    tags: parseArr<string>(tags_json),
  };
}

export async function exportJson() {
  const rows = await exportAllRows();
  const data = {
    format: 'personal-opac',
    version: 1,
    app: getAppName(),
    app_version: APP_VERSION,
    exported_at: new Date().toISOString(),
    note: 'ローカル表紙画像（covers）は含まれません。完全なバックアップは .sqlite 保存を使用してください。',
    items: rows.map(structured),
  };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${appSlug()}-${stamp()}.json`);
}

const CSV_COLUMNS: [string, (r: ReturnType<typeof structured>) => unknown][] = [
  ['id', (r) => r.id],
  ['資料種別', (r) => r.material_type],
  ['タイトル', (r) => r.title],
  ['サブタイトル', (r) => r.subtitle],
  ['タイトルヨミ', (r) => r.title_kana],
  ['著者', (r) => r.authors.map((a) => `${a.name}（${a.role}）`).join(' / ')],
  ['出版者', (r) => r.publisher],
  ['出版日', (r) => r.published_date],
  ['版', (r) => r.edition],
  ['形態', (r) => r.extent],
  ['言語', (r) => r.language],
  ['シリーズ・誌名', (r) => r.series_title],
  ['巻', (r) => r.volume],
  ['号', (r) => r.issue],
  ['イベント・会期', (r) => r.event_info],
  ['ISBN', (r) => ids(r.identifiers, 'ISBN')],
  ['ISSN', (r) => ids(r.identifiers, 'ISSN')],
  ['NCID', (r) => ids(r.identifiers, 'NCID')],
  ['その他ID', (r) => r.identifiers.filter((i) => !['ISBN', 'ISSN', 'NCID'].includes(i.id_type)).map((i) => `${i.id_type}:${i.id_value}`).join(' ')],
  ['入手区分', (r) => r.acquisition_type],
  ['入手日', (r) => r.acquired_date],
  ['入手先', (r) => r.acquired_from],
  ['支払額', (r) => r.price],
  ['通貨', (r) => r.currency],
  ['定価', (r) => r.list_price],
  ['状態', (r) => r.status],
  ['配架場所', (r) => r.location],
  ['貸出先', (r) => r.lent_to],
  ['NDC', (r) => r.ndc],
  ['タグ', (r) => r.tags.join(' / ')],
  ['メモ', (r) => r.notes],
  ['感想・内容メモ', (r) => r.review],
  ['書影URL', (r) => r.cover_url],
  ['カスタム項目', (r) => JSON.stringify(r.custom)],
  ['登録日時', (r) => r.created_at],
  ['更新日時', (r) => r.updated_at],
];

function ids(list: Identifier[], type: string) {
  return list.filter((i) => i.id_type === type).map((i) => i.id_value).join(' ');
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportCsv() {
  const rows = (await exportAllRows()).map(structured);
  const lines = [CSV_COLUMNS.map(([h]) => csvCell(h)).join(',')];
  for (const r of rows) lines.push(CSV_COLUMNS.map(([, f]) => csvCell(f(r))).join(','));
  // Excel で文字化けしないよう BOM 付き UTF-8
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${appSlug()}-${stamp()}.csv`);
}

/** 全項目の Excel（.xlsx）。CSV と同じ列構成なので、そのまま取り込み直せる */
export async function exportXlsx() {
  const rows = (await exportAllRows()).map(structured);
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const data: unknown[][] = [];
  data.push(CSV_COLUMNS.map(([h]) => ({ value: h, fontWeight: 'bold', backgroundColor: '#1E3A5F', textColor: '#FFFFFF' })));
  for (const r of rows) {
    data.push(
      CSV_COLUMNS.map(([, f]) => {
        const v = f(r);
        if (typeof v === 'number') return { value: v, type: Number };
        return { value: v === null || v === undefined ? '' : String(v), alignVertical: 'top' };
      }),
    );
  }
  const widths: Record<string, number> = { id: 10, タイトル: 36, サブタイトル: 24, 著者: 24, メモ: 30, '感想・内容メモ': 40, 出版者: 18 };
  const blob = await writeXlsxFile(data as never, {
    sheet: '蔵書',
    columns: CSV_COLUMNS.map(([h]) => ({ width: widths[h] ?? 12 })),
    stickyRowsCount: 1,
  } as never).toBlob();
  downloadBlob(blob, `${appSlug()}-${stamp()}.xlsx`);
}
