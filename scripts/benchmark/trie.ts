import type { Index } from "./types";

// 幅優先で親ごとに子を連続配置する。ノード番号がそのまま辺の行き先になる。
function tables(bytes: Uint8Array) {
  const { buffer, byteOffset, byteLength } = bytes;
  const size = (byteLength - 8) / 10;
  return {
    child: new Uint32Array(buffer, byteOffset, size + 1),
    // 上位31ビットは先頭キーの位置、下位1ビットはこのノードで終わるキーの有無。
    first: new Uint32Array(buffer, byteOffset + 4 * (size + 1), size + 1),
    label: new Uint16Array(buffer, byteOffset + 4 * (2 * size + 2), size),
  };
}

export const trie: Index = {
  encode(keys) {
    // ソート済みなので、直前のキーと共有しない部分だけノードが増える。
    let size = 1;
    let previous = "";
    for (const key of keys) {
      let common = 0;
      while (common < key.length && key[common] === previous[common]) common++;
      size += key.length - common;
      previous = key;
    }
    const bytes = new Uint8Array(10 * size + 8);
    const { child, first, label } = tables(bytes);
    first[0] = Number(keys[0] === "");
    first[size] = keys.length * 2;
    // 未処理ノードの child 欄には、一時的に対象キー範囲の終端を保持する。
    child[0] = keys.length;
    let next = 1;
    let parent = 0;
    for (let depth = 0; parent < size; depth++) {
      const levelEnd = next;
      for (; parent < levelEnd; parent++) {
        const end = child[parent];
        child[parent] = next;
        let i = (first[parent] >>> 1) + (first[parent] & 1);
        while (i < end) {
          const unit = keys[i].charCodeAt(depth);
          label[next] = unit;
          first[next] = i * 2 + Number(keys[i].length === depth + 1);
          do {
            i++;
          } while (i < end && keys[i].charCodeAt(depth) === unit);
          child[next++] = i;
        }
      }
    }
    child[size] = next;
    return bytes;
  },

  decode(bytes) {
    const { child, first, label } = tables(
      bytes.byteOffset % 4 ? Uint8Array.from(bytes) : bytes,
    );
    return (query) => {
      let node = 0;
      // 右端の子をたどる間は親の終端を引き継ぐ。根の終端は最終キーの位置 + 1。
      let end = first[first.length - 1] >>> 1;
      for (let i = 0; i < query.length; i++) {
        const unit = query.charCodeAt(i);
        let lo = child[node];
        const stop = child[node + 1];
        let hi = stop;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (label[mid] < unit) lo = mid + 1;
          else hi = mid;
        }
        if (lo === stop || label[lo] !== unit) return [0, 0, false];
        if (lo + 1 < stop) end = first[lo + 1] >>> 1;
        node = lo;
      }
      return [first[node] >>> 1, end, Boolean(first[node] & 1)];
    };
  },
};
