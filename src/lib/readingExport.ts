/** 読書記録の書き出し（CSV / JSON / Excel）。蔵書の書き出しとは別ファイルになる */
import { exportAllReadingLogs } from '../db/readingRepo';
import { downloadBlob } from './fileAccess';
import { APP_VERSION, appSlug, getAppName } from './appName';
import { MATERIAL_TYPES, READING_STATUSES, type ReadingLog } from '../types';
import { fileStamp } from './share/fields';

const COLUMNS: [string, number, (r: ReadingLog) => string | number | null][] = [
  ['タイトル', 36, (r) => r.title],
  ['サブタイトル', 24, (r) => r.subtitle],
  ['著者・編者', 24, (r) => r.authors],
  ['出版者', 18, (r) => r.publisher],
  ['出版日', 11, (r) => r.published_date],
  ['資料種別', 12, (r) => MATERIAL_TYPES[r.material_type] ?? r.material_type],
  ['シリーズ・誌名', 20, (r) => r.series_title],
  ['巻', 6, (r) => r.volume],
  ['号', 6, (r) => r.issue],
  ['ISBN', 16, (r) => r.isbn],
  ['ISSN', 11, (r) => r.issn],
  ['NCID', 13, (r) => r.ncid],
  ['NDL書誌ID', 13, (r) => r.ndl_id],
  ['その他ID', 16, (r) => r.other_id],
  ['状況', 13, (r) => READING_STATUSES[r.reading_status] ?? r.reading_status],
  ['収蔵館・借りた場所', 20, (r) => r.library_name],
  ['請求記号', 12, (r) => r.call_number],
  ['借りた日', 12, (r) => r.borrowed_date],
  ['返却期限', 12, (r) => r.due_date],
  ['返却日・読了日', 12, (r) => r.returned_date],
  ['評価', 6, (r) => r.rating],
  ['タグ', 20, (r) => r.tags.join(' / ')],
  ['感想・内容メモ', 50, (r) => r.review],
  ['登録日時', 18, (r) => r.created_at],
  ['更新日時', 18, (r) => r.updated_at],
  // 取り込み時に同じ記録を見分けるためのID（編集しないでください）
  ['ID', 38, (r) => r.id],
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function baseName() {
  return `${appSlug()}-reading-${fileStamp()}`;
}

export async function exportReadingCsv() {
  const rows = await exportAllReadingLogs();
  const lines = [COLUMNS.map(([h]) => csvCell(h)).join(',')];
  for (const r of rows) lines.push(COLUMNS.map(([, , f]) => csvCell(f(r))).join(','));
  downloadBlob(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${baseName()}.csv`);
}

export async function exportReadingJson() {
  const rows = await exportAllReadingLogs();
  const data = {
    format: 'personal-opac-reading-log',
    version: 1,
    app: getAppName(),
    app_version: APP_VERSION,
    exported_at: new Date().toISOString(),
    note: '撮影した表紙画像は含まれません。完全なバックアップはデータベースファイル（.sqlite形式）への保存を使ってください。',
    reading_logs: rows,
  };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${baseName()}.json`);
}

export async function exportReadingXlsx() {
  const rows = await exportAllReadingLogs();
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const data: unknown[][] = [];
  data.push([{ value: `${getAppName()} 読書記録`, fontWeight: 'bold', fontSize: 14 }]);
  data.push([{ value: `${rows.length} 件 ／ 作成日 ${new Date().toLocaleDateString('ja-JP')}`, textColor: '#777777' }]);
  data.push([]);
  const headerRow = data.length + 1;
  data.push(COLUMNS.map(([h]) => ({ value: h, fontWeight: 'bold', backgroundColor: '#1E3A5F', textColor: '#FFFFFF' })));
  for (const r of rows) {
    data.push(COLUMNS.map(([, , f]) => {
      const v = f(r);
      return typeof v === 'number' ? { value: v, type: Number } : { value: v ?? '', wrap: true, alignVertical: 'top' };
    }));
  }
  const blob = await writeXlsxFile(data as never, {
    sheet: '読書記録',
    columns: COLUMNS.map(([, w]) => ({ width: w })),
    stickyRowsCount: headerRow,
  } as never).toBlob();
  downloadBlob(blob, `${baseName()}.xlsx`);
}
