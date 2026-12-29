import type { Index } from "./types";

// UTF-16 の各コード単位を辺にする。根は 1、check の 0 は未使用。
function encode(keys: string[]) {
  const base: number[] = [];
  const check: number[] = [0, -1];
  const start: number[] = [];
  const end: number[] = [];
  let free = 2;

  function build(node: number, depth: number, lo: number, hi: number) {
    // 末端フラグを開始位置の符号に埋め込む。完全一致は必ず区間の先頭。
    const exact = keys[lo]?.length === depth;
    start[node] = exact ? ~lo : lo;
    end[node] = hi;
    if (exact) lo++;
    if (lo === hi) return;

    // 昇順のキーを次の文字で区切り、兄弟全員が入る空き位置を探す。
    const labels: number[] = [];
    const bounds = [lo];
    for (let i = lo; i < hi; ) {
      const label = keys[i].charCodeAt(depth);
      labels.push(label);
      do {
        i++;
      } while (i < hi && keys[i].charCodeAt(depth) === label);
      bounds.push(i);
    }

    while (check[free]) free++;
    let offset = free - labels[0];
    search: for (;;) {
      for (const label of labels) {
        if (check[offset + label]) {
          offset++;
          continue search;
        }
      }
      break;
    }
    base[node] = offset;
    for (const label of labels) check[offset + label] = node;
    for (let i = 0; i < labels.length; i++) {
      build(offset + labels[i], depth + 1, bounds[i], bounds[i + 1]);
    }
  }

  build(1, 0, 0, keys.length);
  const length = check.length;
  const data = new Int32Array(length * 4);
  data.set(base);
  data.set(check, length);
  data.set(start, length * 2);
  data.set(end, length * 3);
  return new Uint8Array(data.buffer);
}

export const doubleArray: Index = {
  encode,
  decode(bytes) {
    const aligned = bytes.byteOffset % 4 ? new Uint8Array(bytes) : bytes;
    const data = new Int32Array(
      aligned.buffer,
      aligned.byteOffset,
      aligned.byteLength / 4,
    );
    const length = data.length / 4;
    const base = data.subarray(0, length);
    const check = data.subarray(length, length * 2);
    const start = data.subarray(length * 2, length * 3);
    const end = data.subarray(length * 3);
    return (query) => {
      let node = 1;
      for (let i = 0; i < query.length; i++) {
        const next = base[node] + query.charCodeAt(i);
        if (check[next] !== node) return [0, 0, false];
        node = next;
      }
      const first = start[node];
      return [first < 0 ? ~first : first, end[node], first < 0];
    };
  },
};
