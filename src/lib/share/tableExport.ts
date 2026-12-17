/** Excel（.xlsx）/ CSV 出力（選択項目のみ） */
import { downloadBlob } from '../fileAccess';
import { creditText, defaultListTitle, fileStamp, safeFileName, type FieldDef, type ShareRow } from './fields';

export interface ListMeta {
  title: string;
  note: string;
}

function cellText(f: FieldDef, r: ShareRow) {
  return f.get(r);
}

export async function exportXlsx(rows: ShareRow[], fields: FieldDef[], meta: ListMeta): Promise<void> {
  // 軽量化のため、使うときだけ読み込む（別チャンク）
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const head = '#1E3A5F';
  const data: unknown[][] = [];
  data.push([{ value: meta.title.trim() || defaultListTitle(), fontWeight: 'bold', fontSize: 14 }]);
  if (meta.note.trim()) data.push([{ value: meta.note.trim(), textColor: '#555555' }]);
  data.push([{ value: `${rows.length} 冊 ／ ${creditText()}`, textColor: '#777777' }]);
  data.push([]);
  const headerRowIndex = data.length + 1; // 1-based
  data.push(fields.map((f) => ({ value: f.label, fontWeight: 'bold', backgroundColor: head, textColor: '#FFFFFF', alignVertical: 'center' })));
  for (const r of rows) data.push(fields.map((f) => ({ value: cellText(f, r), wrap: true, alignVertical: 'top' })));

  const blob = await writeXlsxFile(data as never, {
    sheet: '蔵書リスト',
    columns: fields.map((f) => ({ width: f.width })),
    stickyRowsCount: headerRowIndex,
  } as never).toBlob();
  downloadBlob(blob, `${safeFileName(meta.title)}-${fileStamp()}.xlsx`);
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** UTF-8 BOM 付き CSV（Excel で文字化けしない） */
export function exportCsvSelected(rows: ShareRow[], fields: FieldDef[], meta: ListMeta): void {
  const lines = [fields.map((f) => csvCell(f.label)).join(',')];
  for (const r of rows) lines.push(fields.map((f) => csvCell(cellText(f, r))).join(','));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${safeFileName(meta.title)}-${fileStamp()}.csv`);
}
