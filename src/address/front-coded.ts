// キーは重複なし、JavaScriptの文字列昇順。前方一致範囲 [start,end) と先頭が完全一致かを返す。
// 該当なしは [0,0,false]。空文字は呼び出し側で除外する。
export type Search = (
  query: string,
  // 以前の接頭辞で絞った範囲。範囲の指定に対応しない索引では無視する。
  lo?: number,
  hi?: number,
) => [start: number, end: number, exact: boolean];
export type Index = {
  encode(keys: string[]): Uint8Array;
  decode(bytes: Uint8Array): Search;
};
// upper=true のときは前方一致の末尾も飛ばす。
function before(key: string, q: string, upper: boolean) {
  return key < q || (upper && key.startsWith(q));
}

export function bound(keys: string[], q: string, upper: boolean) {
  let lo = 0,
    hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(keys[mid], q, upper)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function ranges(
  find: (
    q: string,
    upper: boolean,
    lo: number,
    hi?: number,
  ) => [number, string | undefined],
): Search {
  return (q, lo = 0, hi) => {
    const [start, key] = find(q, false, lo, hi);
    if (!key?.startsWith(q)) return [0, 0, false];
    return [start, find(q, true, start + 1, hi)[0], key === q];
  };
}

// 16件ごとに全文を置き、他は直前との共通長・残りの長さ・残りのUTF-16を記録する。
const block = 16;
export const frontCoded: Index = {
  encode(keys) {
    const words: number[] = [];
    let prev = "";
    keys.forEach((key, i) => {
      if (key.length > 65535) throw new RangeError("Address key too long");
      let n = 0;
      if (i % block) while (n < key.length && key[n] === prev[n]) n++;
      words.push(n, key.length - n);
      for (let j = n; j < key.length; j++) words.push(key.charCodeAt(j));
      prev = key;
    });
    return new Uint8Array(Uint16Array.from(words).buffer);
  },
  decode(bytes) {
    const words = new Uint16Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 2,
    );
    const heads: string[] = [],
      offsets: number[] = [];
    const read = (pos: number, prev: string) =>
      prev.slice(0, words[pos]) +
      String.fromCharCode(...words.subarray(pos + 2, pos + 2 + words[pos + 1]));
    for (let pos = 0, i = 0; pos < words.length; i++) {
      if (i % block === 0) {
        heads.push(read(pos, ""));
        offsets.push(pos);
      }
      pos += 2 + words[pos + 1];
    }
    return ranges((q, upper) => {
      const b = Math.max(0, bound(heads, q, upper) - 1);
      let pos = offsets[b],
        i = b * block,
        key = "";
      while (pos < words.length) {
        key = read(pos, key);
        if (!before(key, q, upper)) return [i, key];
        pos += 2 + words[pos + 1];
        i++;
      }
      return [i, undefined];
    });
  },
};
