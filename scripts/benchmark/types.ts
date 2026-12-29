// キーは重複なし、JavaScriptの文字列昇順。前方一致範囲 [start,end) と先頭が完全一致かを返す。
// 該当なしは [0,0,false]。空文字は呼び出し側で除外する。
export type Search = (
  query: string,
) => [start: number, end: number, exact: boolean];
export type Index = {
  encode(keys: string[]): Uint8Array;
  decode(bytes: Uint8Array): Search;
};
