/** 初回テスト用サンプルデータ（一般書籍・学会誌『化石』複数号・博物館図録・同人誌） */
import { saveItem } from './repo';
import { emptyDraft } from '../lib/draft';
import { compressImage } from '../lib/image';
import type { ItemDraft } from '../types';

/** サンプル用にCanvasで簡易な表紙を描き、WebP圧縮して返す */
async function drawCover(title: string, sub: string, bg: string, fg = '#ffffff'): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 840;
  c.height = 1188;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(60, 60, c.width - 120, c.height - 120);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.font = 'bold 76px sans-serif';
  const lines = title.match(/.{1,9}/g) ?? [title];
  lines.forEach((l, i) => g.fillText(l, c.width / 2, 420 + i * 100));
  g.font = '40px sans-serif';
  g.fillText(sub, c.width / 2, c.height - 180);
  const png = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
  return compressImage(png);
}

const d = (patch: Partial<ItemDraft>): ItemDraft => ({ ...emptyDraft(), ...patch });

export async function insertSampleData(): Promise<number> {
  const samples: ItemDraft[] = [
    d({
      material_type: 'book',
      title: '吾輩は猫である',
      title_kana: 'ワガハイ ワ ネコ デ アル',
      publisher: '新潮社',
      published_date: '2003-06',
      series_title: '新潮文庫',
      extent: '610p ; 16cm',
      acquisition_type: 'used',
      acquired_date: '2025-04-12',
      acquired_from: '神保町の古書店',
      price: 300,
      list_price: 629,
      location: '自宅本棚A',
      ndc: '913.6',
      notes: '（サンプル）一般書籍の例。ISBNからBooks/NDLサーチへの外部リンクが生成されます。',
      authors: [{ name: '夏目漱石', name_kana: 'ナツメ ソウセキ', role: '著' }],
      identifiers: [{ id_type: 'ISBN', id_value: '9784101010014' }],
      tags: ['文学', 'サンプル'],
    }),
    ...[
      { vol: '115', iss: '', date: '2024-03', title: '特集：白亜紀のアンモナイト' },
      { vol: '116', iss: '', date: '2024-09', title: '特集：中新世の哺乳類化石' },
      { vol: '117', iss: '', date: '2025-03', title: '特集：微化石研究の最前線' },
      { vol: '118', iss: '', date: '2025-09', title: '' },
    ].map((x, i) =>
      d({
        material_type: 'journal',
        title: `化石 ${x.vol}`,
        subtitle: x.title || null,
        title_kana: 'カセキ',
        series_title: '化石',
        volume: x.vol,
        issue: x.iss || null,
        publisher: '日本古生物学会',
        published_date: x.date,
        acquisition_type: 'society',
        acquired_date: x.date + '-20',
        acquired_from: '日本古生物学会（会員配布）',
        price: 0,
        location: '研究室',
        ndc: '457',
        notes: '（サンプル）学会誌の例。シリーズ／雑誌まとめ表示で巻号順に並びます。',
        tags: i < 2 ? ['古生物学', '学会誌', 'サンプル'] : ['古生物学', '学会誌'],
        custom_json: JSON.stringify({ 会員番号: 'M-0000', 受領方法: '郵送' }),
      }),
    ),
    d({
      material_type: 'catalog',
      title: '特別展 大恐竜展 図録',
      subtitle: '太古の巨人たち',
      title_kana: 'トクベツテン ダイキョウリュウテン ズロク',
      publisher: '架空自然史博物館',
      published_date: '2025-07',
      event_info: '特別展「大恐竜展」2025年7月12日〜10月13日 架空自然史博物館',
      extent: '240p ; 30cm',
      acquisition_type: 'new',
      acquired_date: '2025-08-03',
      acquired_from: '架空自然史博物館 ミュージアムショップ',
      price: 3000,
      location: '自宅本棚B',
      notes: '（サンプル）ISBNなしの展示図録の例。表紙はアプリ内でWebP圧縮して保存しています。',
      authors: [{ name: '架空自然史博物館', role: '編' }],
      tags: ['図録', '恐竜', 'サンプル'],
      custom_json: JSON.stringify({ 会場: '本館地下1階', 半券: 'あり' }),
    }),
    d({
      material_type: 'doujin',
      title: 'アンモナイト観察ノート vol.3',
      title_kana: 'アンモナイト カンサツ ノート',
      publisher: 'サークル化石部',
      published_date: '2025-12-30',
      series_title: 'アンモナイト観察ノート',
      volume: '3',
      event_info: 'コミックマーケット107 2日目 東ヨ-00a',
      extent: '36p ; A5',
      acquisition_type: 'new',
      acquired_date: '2025-12-30',
      acquired_from: 'コミックマーケット107',
      price: 500,
      location: '自宅本棚A',
      notes: '（サンプル）同人誌の例。即売会情報は「イベント・会期」に記録します。',
      authors: [{ name: '化石部長', role: '著' }],
      tags: ['同人誌', 'アンモナイト', 'サンプル'],
      custom_json: JSON.stringify({ 頒布形態: '新刊', 特典: 'ポストカード' }),
    }),
  ];

  const covers: Record<number, () => Promise<Blob>> = {
    5: () => drawCover('大恐竜展', '架空自然史博物館 2025', '#1e3a5f'),
    6: () => drawCover('アンモナイト観察ノート', 'vol.3 サークル化石部', '#9a3412'),
  };

  for (let i = 0; i < samples.length; i++) {
    const draft = samples[i];
    if (covers[i]) {
      try {
        draft.coverBlob = await covers[i]();
      } catch {
        /* 表紙生成に失敗しても登録は続ける */
      }
    }
    await saveItem(draft);
  }
  return samples.length;
}
