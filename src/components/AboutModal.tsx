import { useEffect, type ReactNode } from 'react';
import { APP_VERSION, useAppName } from '../lib/appName';
import { setAboutModalOpen, useAboutModalOpen } from '../lib/ui';
import { IconX } from './Icons';

export function AboutModal() {
  const open = useAboutModalOpen();
  if (!open) return null;
  return <AboutBody />;
}

function H({ children }: { children: ReactNode }) {
  return <h3 className="mt-4 mb-1.5 text-sm font-bold text-brand-700">{children}</h3>;
}

function AboutBody() {
  const name = useAppName();
  const close = () => setAboutModalOpen(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="このアプリについて・プライバシー"
        className="sheet-safe max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-xl bg-white p-4 text-sm leading-relaxed shadow-xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center gap-3">
          <img src="./favicon.svg" alt="" className="h-10 w-10" />
          <div>
            <h2 className="text-base font-bold text-brand-700">{name}</h2>
            <div className="text-xs text-slate-500">個人用蔵書管理アプリ ・ バージョン {APP_VERSION}</div>
          </div>
          <button className="btn btn-ghost ml-auto p-1.5" onClick={close} aria-label="閉じる">
            <IconX />
          </button>
        </div>

        <H>プライバシー</H>
        <ul className="list-disc space-y-1 pl-5 text-slate-700">
          <li>
            <b>蔵書データは、この端末の中と、利用者が自分で選んだ保存先（データベースファイル、または自分のGoogleドライブ）にだけ保存されます。</b>
            開発者のサーバーへ送信・収集されることはありません。アカウント登録もありません。
          </li>
          <li>
            「Googleドライブと同期」は、利用者がオンにしたときだけ動きます。データはブラウザから利用者自身のGoogleドライブへ直接送られ、開発者を経由しません。
            アプリが扱えるのは、このアプリが作成したファイルだけです（権限：drive.file）。ログイン情報（一時的なアクセス権）はこの端末にのみ保存されます。
          </li>
          <li>
            ISBNやキーワードで書誌情報を検索したときだけ、その検索語が公開の書誌API（openBD・国立国会図書館サーチ・Open Library・Google Books、設定時はご自身で指定したプロキシ）へ送られます。
            書影画像はそれらの外部サイトから表示されます。
          </li>
          <li>アクセス解析・広告・トラッキングは使用していません。</li>
          <li>ブラウザのサイトデータを消去すると、端末の中の蔵書データも消えます。Googleドライブとの同期か、データベースファイルへの保存でバックアップしてください。</li>
        </ul>

        <H>インストール方法（アプリとして使う）</H>
        <dl className="space-y-2 text-slate-700">
          <div>
            <dt className="font-semibold">PC（Chrome / Edge）</dt>
            <dd>アドレスバー右端の「インストール」アイコン、またはメニュー →「アプリをインストール」。</dd>
          </div>
          <div>
            <dt className="font-semibold">iPhone / iPad（Safari）</dt>
            <dd>共有ボタン →「ホーム画面に追加」。名前はこの画面で自由に変更できます。</dd>
          </div>
          <div>
            <dt className="font-semibold">Android（Chrome）</dt>
            <dd>メニュー（⋮）→「アプリをインストール」または「ホーム画面に追加」。</dd>
          </div>
        </dl>
        <p className="mt-1 text-xs text-slate-500">インストール後はオフラインでも起動できます。新しいバージョンが公開されると、画面下部に更新の案内が出ます。</p>

        <H>かんたんな使い方</H>
        <ol className="list-decimal space-y-1 pl-5 text-slate-700">
          <li>「登録」から ISBN のバーコード読み取り・入力・手入力で資料を登録します。</li>
          <li>「蔵書」で横断検索・絞り込み。「共有・出力」で Excel / PDF / 画像に書き出せます。</li>
          <li>画面上部の保存状態の表示から、Googleドライブとの同期やファイルへのバックアップを設定します。</li>
        </ol>
        <p className="mt-1 text-xs">
          <a href="#/help" onClick={close} className="text-brand-600 underline underline-offset-2">
            📖 くわしい使い方を見る
          </a>
        </p>

        <H>ライセンス</H>
        <p className="text-slate-700">
          本アプリは MIT License で公開されているオープンソースソフトウェアです。主な利用ライブラリ：SQLite（パブリックドメイン）／@sqlite.org/sqlite-wasm（Apache-2.0）、React（MIT）、@zxing/library（Apache-2.0）・@zxing/browser（MIT）、write-excel-file（MIT）。各ライブラリの著作権はそれぞれの作者に帰属します。
        </p>
        <p className="mt-3 flex flex-wrap gap-3 text-xs">
          <a href="./privacy.html" className="text-brand-600 underline underline-offset-2">
            プライバシーポリシー（全文）
          </a>
          <a href="./terms.html" className="text-brand-600 underline underline-offset-2">
            利用規約
          </a>
          <a href="https://github.com/AquaMarin-PaleoAstera/my-opac" className="text-brand-600 underline underline-offset-2" target="_blank" rel="noreferrer">
            ソースコード（GitHub）
          </a>
        </p>
      </div>
    </div>
  );
}
