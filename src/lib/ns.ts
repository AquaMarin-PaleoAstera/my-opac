/**
 * ブラウザ内ストレージの内部識別子（OPFS フォルダ名・IndexedDB 名・localStorage キーの接頭辞）。
 *
 * ⚠ これは画面に出る「アプリ名」とは無関係の内部IDです。
 *   値を変えると、既存利用者のブラウザ内データ（蔵書DB・設定）が読めなくなるため変更しないでください。
 *   アプリ名は設定画面、または環境変数 VITE_DEFAULT_OPAC_PREFIX で変更します。
 */
export const STORAGE_NS = 'kura-opac';

/** localStorage キーを作る */
export const lsKey = (name: string) => `${STORAGE_NS}:${name}`;
