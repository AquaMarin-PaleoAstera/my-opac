/** 使い方・マニュアル */
import { useEffect, type ReactNode } from 'react';
import { queryParams } from '../lib/router';
import { setAboutModalOpen, setStorageModalOpen } from '../lib/ui';
import { useAppName } from '../lib/appName';
import { googleClientId } from '../lib/gdrive';
import { DB_FILE_LABEL } from '../components/StorageModal';

const SECTIONS = [
  { id: 'start', title: 'はじめに' },
  { id: 'install', title: 'アプリとして使う（ホーム画面に追加）' },
  { id: 'add', title: '本を登録する' },
  { id: 'browse', title: '探す・見る・直す' },
  { id: 'notes', title: '感想・メモを書く' },
  { id: 'log', title: '読書記録（借りて読んだ本）' },
  { id: 'share', title: '一覧を共有・印刷する' },
  { id: 'import', title: 'Excel・CSVから取り込む' },
  { id: 'storage', title: 'データの保存とバックアップ' },
  { id: 'drive', title: 'Googleドライブと同期する' },
  { id: 'file', title: 'ファイルに保存する' },
  { id: 'move', title: '別の端末へ引っ越す' },
  { id: 'faq', title: 'よくある質問・困ったとき' },
] as const;

export function HelpPage({ path }: { path: string }) {
  const appName = useAppName();
  const target = queryParams(path).get('s');

  useEffect(() => {
    if (target) document.getElementById(`help-${target}`)?.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }, [target]);

  const jump = (id: string) => document.getElementById(`help-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-8">
      <div>
        <h1 className="text-lg font-bold text-brand-700">使い方</h1>
        <p className="text-sm text-slate-500">{appName} の使い方と、データの保存・バックアップの方法を説明します。</p>
      </div>

      <nav className="card p-3" aria-label="目次">
        <div className="mb-1 text-xs font-bold text-slate-500">目次</div>
        <ol className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          {SECTIONS.map((s, i) => (
            <li key={s.id}>
              <button className="text-left text-brand-600 hover:underline" onClick={() => jump(s.id)}>
                {i + 1}. {s.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <Sec id="start">
        <p>
          {appName} は、手元の本・学会誌・展示図録・同人誌・抜刷などを記録する、自分専用の蔵書目録（図書館の検索システムのようなもの）です。
          バーコードを読み取るだけで、書名や著者などの情報を自動で入力できます。
        </p>
        <Points
          items={[
            'アカウント登録は不要です。開いてすぐ使えます。',
            '登録したデータは、使っている端末（スマホやPC）の中に自動で保存されます。インターネットにつながっていなくても使えます。',
            '開発者のサーバーにデータが送られることはありません。',
          ]}
        />
        <Tip>
          まずは「蔵書」画面の「サンプルで試す」で、見本のデータを入れて触ってみるのがおすすめです。見本はあとで「データ」画面から削除できます。
        </Tip>
      </Sec>

      <Sec id="install">
        <p>ホーム画面（PCではアプリ一覧）に追加すると、ふつうのアプリと同じようにアイコンから起動できます。</p>
        <Table
          head={['端末', '手順']}
          rows={[
            ['iPhone・iPad', 'Safariでこのページを開き、下の共有ボタン（□に↑）→「ホーム画面に追加」。名前はこの画面で自由に変えられます。'],
            ['Android', 'Chromeでこのページを開き、右上のメニュー（⋮）→「アプリをインストール」または「ホーム画面に追加」。'],
            ['PC（Chrome・Edge）', 'アドレスバーの右端にあるインストールのアイコン、またはメニュー →「アプリをインストール」。'],
          ]}
        />
        <Warn>
          <b>iPhoneでは必ずホーム画面に追加して使ってください。</b>
          Safariで開いたまま使っていると、しばらく使わなかったときにiPhoneがデータを自動で消してしまうことがあります。ホーム画面に追加したアプリはその対象外です。
        </Warn>
        <p className="text-xs text-slate-500">新しいバージョンが出ると、画面の下に「新しいバージョンが利用可能です［更新］」と表示されます。</p>
      </Sec>

      <Sec id="add">
        <p>下のメニュー（PCでは左のメニュー）の「登録」から、3つの方法で登録できます。</p>
        <H>バーコード読取</H>
        <p>
          カメラで本の裏表紙のバーコード（978・979で始まるISBN）を写すと、書誌情報を自動で取り込みます。雑誌のバーコード（491で始まるもの）にも対応しています。
          カメラが使えないときは、その下の欄にISBNを直接入力して「取得」を押してください。
        </p>
        <H>ID・キーワード検索</H>
        <p>
          書名や著者名などのキーワード、またはISBN・ISSNで検索し、候補から選んで登録します。
          「書名・著者・出版者を分けて検索」を開くと、項目ごとに分けて絞り込めます。
        </p>
        <Points
          items={[
            '検索先：国立国会図書館サーチ（和書）・Open Library（洋書）・Google Books・openBD。',
            '国立国会図書館サーチは返事に10〜20秒かかることがあります。結果は届いた順に表示されます。',
            '候補を選ぶと、表紙画像や価格など足りない項目を自動で補います。登録前に内容を確認・修正できます。',
          ]}
        />
        <H>手入力・カメラ</H>
        <p>ISBNのない展示図録・同人誌・抜刷などは、手入力で登録します。表紙を撮影すると、自動で小さく圧縮して保存します。</p>
        <Tip>「連続登録モード」をオンにすると、入手日・入手先・配架場所を次の本にも引き継ぐので、まとめて登録するときに便利です。</Tip>
      </Sec>

      <Sec id="browse">
        <Points
          items={[
            '「蔵書」画面の検索欄に言葉を入れると、書名・著者・出版者・メモなど、すべての項目から探せます。',
            '資料の種類・状態・配架場所・タグで絞り込めます。表示は「リスト」「書影（表紙）」「シリーズ」から選べます。',
            '本をタップすると詳細が開きます。「編集」で内容を直したり、削除したりできます。',
            '「データ」画面では、冊数や金額の統計、ISBNの重複チェック、アプリ名の変更ができます。',
          ]}
        />
      </Sec>

      <Sec id="notes">
        <p>
          本の詳細画面には、書誌を直す「編集」ボタンとは別に、<b>その場で書ける2つのメモ欄</b>があります。「編集」を開かなくても、読みながらすぐ書き足せます。
        </p>
        <Table
          head={['メモ欄', '書く内容']}
          rows={[
            ['感想・内容メモ', '読んだ感想、内容の要約、参考になった章やページ、引用したい一文など'],
            ['メモ（管理メモ）', '買ったときの状況、本の状態（書き込みあり・帯なし）、保管や貸出の補足など'],
          ]}
        />
        <Steps
          items={[
            <>書いていないときは「<b>感想を入力</b>」「<b>メモを入力</b>」を押す（書いてあるときは「感想を編集」「メモを編集」）。</>,
            '入力欄が開くので、改行を使って自由に書く。',
            <>「<b>保存</b>」を押す（パソコンでは Ctrl+Enter、Macは ⌘+Enter でも保存できます）。やめるときは「キャンセル」。</>,
          ]}
        />
        <Tip>感想に書いた言葉でも、蔵書画面の検索で本を探せます。一覧では、感想のある本に 💬 のしるしが付きます。</Tip>
        <Tip>共有・出力では「感想・内容メモ」を選べます。「外部・SNS公開用」「ゼミ・身内共有用」では最初からオフ、「全項目（バックアップ用）」ではオンです。</Tip>
      </Sec>

      <Sec id="log">
        <p>
          図書館・大学図書館・研究室などで<b>借りて読んだ本</b>を記録する場所が、下のメニューの「<b>読書記録</b>」です。自分の蔵書とは別枠で記録するので、蔵書の冊数や購入金額の統計には混ざりません。
          データは蔵書と同じデータベースファイル（.sqlite形式）・同じGoogleドライブ同期に一緒に保存されます。
        </p>
        <H>記録する</H>
        <Steps
          items={[
            '「読書記録」を開き、「＋ 読書記録を追加」を押す。',
            <>上の「バーコード・ISBN・キーワードで書誌を自動入力」で、本の情報を自動で入れる（蔵書の登録と同じ仕組みです）。手入力でも大丈夫です。</>,
            <>状況（借用中・読書中／読了・返却済／中断）、<b>収蔵館</b>（借りた場所）、<b>借りた日</b>・返却期限・返却日を入れる。「今日」ボタンで今日の日付が入ります。</>,
            '感想や5段階の評価（星）、タグを書いて「記録する」を押す。',
          ]}
        />
        <Tip>収蔵館は、いちど入力すると候補として表示されるので、次からボタン1つで選べます。</Tip>
        <H>使い方のコツ</H>
        <Points
          items={[
            <>返却期限を入れておくと、借用中の本は期限の3日前から「あと◯日」、過ぎると「期限を◯日過ぎています」と一覧に表示されます。</>,
            <>返したときは、詳細画面の「<b>✓ 返却・読了にする</b>」を押すだけ。今日の日付が返却日に入ります。</>,
            <>詳細画面の「感想・評価」も、「編集」を開かずにその場で書き足せます。星は同じ星をもう一度押すと解除できます。</>,
            <>気に入って購入したら、詳細画面の「<b>蔵書へコピー登録する</b>」で、書誌・表紙・（選べば）感想を蔵書へ引き継げます。読書記録はそのまま残ります。</>,
            '「読書記録」の画面では、借用中・読了済みなどの絞り込み、収蔵館での絞り込み、借りた日順・評価順などの並び替えができます。',
            '「データ」画面から、読書記録だけをExcel・CSV・JSONで書き出したり、Excel・CSVから取り込んだりできます。',
          ]}
        />
      </Sec>

      <Sec id="share">
        <p>「蔵書」画面の共有ボタンから、一覧を書き出せます。対象は「いま絞り込んでいる本」「チェックを付けた本」「すべての本」から選べます。</p>
        <Table
          head={['形式', '向いている使い方']}
          rows={[
            ['Excel（.xlsx）・CSV', '表計算ソフトで並べ替えたり、加工したりしたいとき'],
            ['印刷・PDF', 'ゼミや研究会で配る資料。表形式・目録形式、A4縦・横を選べます'],
            ['画像（PNG・JPEG）', 'SNSに載せるとき。本棚風・リスト風を選べます'],
          ]}
        />
        <Tip>「外部・SNS公開用」などのプリセットを選ぶと、購入価格やメモなどの個人的な項目を自動で隠せます。</Tip>
      </Sec>

      <Sec id="import">
        <p>
          ほかのアプリや自分で作った一覧表、このアプリで書き出した Excel・CSV を、まとめて取り込めます。
          「データ」画面の「<b>📥 CSV・Excel から取り込む</b>」を押します（蔵書用と読書記録用でボタンが分かれています）。
        </p>
        <H>使える表</H>
        <Points
          items={[
            <>形式は <b>Excel（.xlsx）</b>と <b>CSV</b>。CSVの文字コードは UTF-8・Shift_JIS のどちらでも読めます。</>,
            <>1行目（または表題の下の行）に<b>「タイトル」</b>という見出しの列が必要です。「書名」でも大丈夫です。</>,
            '「著者」「出版社」「出版年」「ISBN」「タグ」「配架場所」「メモ」など、見出しの名前から自動で列を見分けます。見分けられなかった列は確認画面に表示され、取り込まれません。',
            '資料種別・所蔵ステータスなどは、「一般書籍」「所蔵」のような表示名で書いて大丈夫です。',
            '著者やタグを1つのセルに複数書くときは「 / 」か「、」で区切ります。役割は「山田太郎（編）」のように括弧で書けます。',
            '読書記録の場合は「収蔵館」「借りた日」「返却期限」「返却日」「評価」（1〜5の数字か★）「感想」などの列が使えます。',
          ]}
        />
        <H>取り込みの流れ</H>
        <Steps
          items={[
            'ファイルを選ぶと、取り込める件数・読み取る列・先頭の数件が表示されます（この時点ではまだ何も変わりません）。',
            <>すでに登録済みのものが含まれていたら、「<b>飛ばす</b>」「<b>上書きして更新</b>」「<b>すべて新しく追加</b>」から選びます。</>,
            '「取り込む」を押すと、まとめて登録されます。途中でエラーになった場合は、何も変更されません。',
          ]}
        />
        <Tip>
          このアプリで書き出した Excel・CSV には資料ごとのIDが入っているので、表計算ソフトで直してから「上書きして更新」で取り込み直せば、まとめて修正できます。
          上書きのとき、空欄のセルは元の値が残ります。
        </Tip>
        <Warn>撮影した表紙画像は Excel・CSV に含まれません。まるごとのバックアップや引っ越しには「データの保存とバックアップ」の方法を使ってください。</Warn>
      </Sec>

      <Sec id="storage">
        <p>
          登録・編集した内容は、<b>使っている端末の中に自動で保存</b>されます。同じ端末で使い続けるだけなら、保存の操作は必要ありません。
        </p>
        <p>
          ただし、端末の故障・紛失・機種変更や、ブラウザのデータ削除をするとデータも消えてしまいます。
          また、スマホとPCなど<b>複数の端末で同じデータを使う</b>には、データを受け渡す方法が必要です。そのために、次の2つの方法を用意しています。
        </p>
        <Table
          head={['方法', 'こんな人に', '手間']}
          rows={[
            [
              <b key="d">☁️ Googleドライブと同期</b>,
              'スマホとPCの両方で使いたい人。スマホ中心の人のバックアップにも。',
              '最初にGoogleでログインするだけ。以後は自動。',
            ],
            [
              <b key="f">📄 ファイルに保存</b>,
              'Googleアカウントを使いたくない人。PCだけで使う人。',
              'PC：最初にファイルを作れば以後は自動。スマホ：必要なときに手動で書き出し。',
            ],
          ]}
        />
        <H>おすすめの組み合わせ</H>
        <Points
          items={[
            'スマホだけで使う → ホーム画面に追加して使い、ときどき「Googleドライブと同期」か「ファイルに書き出す」でバックアップ。',
            'PCだけで使う → 「保存用のファイルを新しく作る」で、OneDriveなどの同期フォルダにファイルを作ると、編集のたびに自動でバックアップされます。',
            'スマホとPCの両方で使う → 両方で「Googleドライブと同期」をオンにするのがいちばん簡単です。',
          ]}
        />
        <p>
          設定は、画面上部の保存状態の表示（例：「💾 この端末に保存中」）を押すと開きます。
          <button className="ml-1 text-brand-600 underline underline-offset-2" onClick={() => setStorageModalOpen(true)}>
            いま開く
          </button>
        </p>
      </Sec>

      <Sec id="drive">
        <p>Googleアカウントでログインすると、データを自分のGoogleドライブに自動で保存し、ほかの端末と同じデータを使えるようになります。</p>
        <H>始め方</H>
        <Steps
          items={[
            '画面上部の保存状態の表示を押して「データの保存とバックアップ」を開く。',
            '「Googleログインで連携」を押し、Googleアカウントを選んで許可する。',
            '最初の端末では、ドライブに「…-library.sqlite」というファイルが作られます。',
            'ほかの端末でも同じGoogleアカウントで「Googleログインで連携」を押すと、ドライブのデータが読み込まれます。',
          ]}
        />
        <H>しくみと注意点</H>
        <Points
          items={[
            '編集すると数秒後に、自動でドライブに保存されます。アプリを開いたときや画面に戻ったときには、ほかの端末での変更を自動で読み込みます。',
            'このアプリが読み書きできるのは、このアプリが作ったファイルだけです。ドライブ内のほかのファイルは見えません。',
            'Googleへのログインは約1時間で切れます。切れたあとに編集すると「Googleに再ログインが必要」と表示されるので、ボタンを1回押してください。編集した内容はその間も端末に保存されています。',
            '2つの端末で、同期する前にそれぞれ編集した場合（電波のない場所で両方を使ったときなど）は、どちらのデータを残すかを確認する画面が出ます。選ばなかったほうの変更は失われるので、心配なときは先に「ファイルに書き出す」で保存してください。',
            '連携を解除しても、端末のデータとドライブのファイルはどちらも消えません。',
          ]}
        />
        {!googleClientId() && (
          <Warn>このアプリでは、まだGoogleドライブ連携の準備がされていません（公開者による設定が必要です）。</Warn>
        )}
      </Sec>

      <Sec id="file">
        <p>
          すべてのデータ（本の情報・表紙画像など）を、1つの<b>{DB_FILE_LABEL}</b>にまとめて保存できます。
          「.sqlite」はファイル名の末尾につく印（拡張子）で、中身はこのアプリ専用の本のデータです。ダブルクリックで開くものではなく、このアプリで読み込んで使います。
        </p>
        <H>PC（Chrome・Edge）の場合</H>
        <Steps
          items={[
            '保存設定で「保存用のファイルを新しく作る」を押し、保存する場所と名前を決める。',
            '「編集したら自動で上書き保存する」をオンにすると、以後は編集のたびにそのファイルへ保存されます。',
            'アプリを開き直したときは、「〇〇への保存を再開する」を1回押してください（ブラウザの安全のしくみです）。',
          ]}
        />
        <Tip>OneDrive・Dropbox・Googleドライブ（パソコン版アプリ）などの同期フォルダの中にファイルを作ると、自動的にクラウドにもバックアップされます。</Tip>
        <H>スマホ・Safari・Firefoxの場合</H>
        <p>ブラウザの仕様で、ファイルへの自動保存はできません。必要なときに手動で書き出し・読み込みをします。</p>
        <Points
          items={[
            '「ファイルに書き出す」：共有メニューが開くので、「“ファイル”に保存」やクラウドのアプリを選びます。',
            '「ファイルから読み込む」：書き出しておいたファイルを選ぶと、そのデータに切り替わります（今のデータは置き換わります）。',
          ]}
        />
        <Tip>
          iPhoneでは、ファイルアプリの「Googleドライブ」の中にあるファイルがうまく開けないことがあります。iPhoneで手動のファイル保存を使うなら「iCloud Drive」に保存するのが確実です。
          スマホとPCで使うなら、ファイルではなく「Googleドライブと同期」を使うのがおすすめです。
        </Tip>
      </Sec>

      <Sec id="move">
        <H>Googleドライブ同期を使っている場合</H>
        <p>新しい端末でアプリを開き、同じGoogleアカウントで「Googleログインで連携」を押すだけです。</p>
        <H>ファイルを使う場合</H>
        <Steps
          items={[
            '古い端末で「ファイルに書き出す」（PCでは保存用のファイル）を用意する。',
            'そのファイルを新しい端末で使える場所（クラウド、メール、USBなど）に置く。',
            '新しい端末でアプリを開き、「ファイルから読み込む」（PCでは「保存しておいたファイルを開く」）でそのファイルを選ぶ。',
          ]}
        />
        <p className="text-xs text-slate-500">配架場所の候補・アプリ名などの「設定」は端末ごとに保存されるため、引っ越し先で設定し直してください。</p>
      </Sec>

      <Sec id="faq">
        <Faq q="スマホで毎回ファイルを読み込んだり書き出したりしないといけないの？">
          いいえ。データは端末の中に自動で保存されるので、同じ端末で使うだけなら何もしなくて大丈夫です。ファイルが必要なのは、バックアップや端末の引っ越しのときだけです。
          複数の端末で使うなら「Googleドライブと同期」を使えば、ファイル操作は一切いりません。
        </Faq>
        <Faq q="バーコードが読み取れない">
          明るい場所で、バーコードが画面の中央に大きく写るようにしてください。カメラの使用を許可していない場合は、ブラウザの設定でこのサイトのカメラを許可してください。
          読み取れない場合は、ISBN（バーコードの上や奥付にある13桁の数字）を直接入力できます。
        </Faq>
        <Faq q="ISBNを入れても本が見つからない">
          古い本や自費出版の本などは、どの検索先にも情報がないことがあります。その場合はそのまま手入力で登録できます。
          検索先が混んでいるときは少し時間をおいて試してください。
        </Faq>
        <Faq q="「Googleに再ログインが必要」と出る">
          Googleへのログインは約1時間で切れるしくみです。保存設定の「Googleにログインし直して同期」を押してください。それまでに編集した内容は端末に保存されているので、失われません。
        </Faq>
        <Faq q="「どちらを残すか確認してください」と出る">
          2つの端末で、同期する前にそれぞれ編集されたときに表示されます。新しく登録した本が多いほうを選ぶのが基本です。
          迷ったら、先に「ファイルに書き出す」でこの端末のデータを保存してから選んでください。
        </Faq>
        <Faq q="データを消してしまった・おかしくなった">
          Googleドライブでは、ファイルの「版の管理」から過去の版に戻せることがあります（ドライブでファイルを右クリック →「ファイル情報」→「版を管理」）。
          ファイルに保存している場合は、そのファイルを「読み込む」と、その時点の状態に戻せます。
        </Faq>
        <Faq q="データはどこかに送られている？">
          本のデータは、端末の中と、あなたが選んだGoogleドライブ・ファイルにだけ保存されます。開発者のサーバーには送られません。
          本の検索をしたときだけ、検索した言葉（ISBNやキーワード）が公開の書誌データベースに送られます。
          <button className="ml-1 text-brand-600 underline underline-offset-2" onClick={() => setAboutModalOpen(true)}>
            プライバシーについて
          </button>
        </Faq>
      </Sec>

    </div>
  );
}

// ---------------------------------------------------------------- 部品

function Sec({ id, children }: { id: string; children: ReactNode }) {
  const idx = SECTIONS.findIndex((s) => s.id === id);
  const n = idx + 1;
  const title = SECTIONS[idx]?.title ?? '';
  return (
    <section id={`help-${id}`} className="card scroll-mt-20 space-y-3 p-4 text-sm leading-relaxed text-slate-700 sm:p-5">
      <h2 className="text-base font-bold text-brand-700">
        {n}. {title}
      </h2>
      {children}
    </section>
  );
}

function H({ children }: { children: ReactNode }) {
  return <h3 className="pt-1 font-bold text-slate-800">{children}</h3>;
}

function Points({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="list-decimal space-y-1 pl-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ol>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return <div className="rounded-md bg-sky-50 p-2.5 text-xs text-sky-900">💡 {children}</div>;
}

function Warn({ children }: { children: ReactNode }) {
  return <div className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-900">⚠ {children}</div>;
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] border-collapse text-xs">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-left font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="border-b border-slate-100 px-2 py-1.5 align-top">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="rounded-md border border-slate-200 p-2.5">
      <summary className="cursor-pointer font-semibold text-slate-800">Q. {q}</summary>
      <div className="mt-2 text-slate-600">{children}</div>
    </details>
  );
}
