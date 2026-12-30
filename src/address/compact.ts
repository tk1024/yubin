import { unzipSync } from "fflate";
import { normalizeAddressInput } from "../normalize";
import { readVarints } from "../varint";
import { ranges } from "./front-coded";
import { decodeSuffixes } from "./suffixes";

export const fields = ["prefecture", "county", "city", "ward", "town"] as const;

// 住所ID順で町域が連続する区間ごとに、親を含まない検索キーの順にIDをつなぐ。
// 同じ並びが「市区町村＋町域」などのキーでも繰り返される。例外は差分で保存する。
export function nextTownIds(
  lengths: Uint8Array,
  postings: Uint32Array,
  parents: Uint8Array,
) {
  const n = lengths.length / fields.length;
  const group = new Uint32Array(n);
  let groups = 0;
  for (let i = 0; i < n; i++) {
    if (!lengths[(i + 1) * fields.length - 1]) groups++;
    group[i] = groups;
  }
  const tail = new Int32Array(groups + 1).fill(-1);
  const next = new Int32Array(n).fill(-1);
  for (let i = 0; i < parents.length; i++) {
    if (parents[i]) continue;
    const id = postings[postings[0] + i] >>> 8;
    const g = group[id];
    if (tail[g] >= 0) next[tail[g]] = id;
    tail[g] = id;
  }
  return next;
}

function decodePostings(
  counts: Uint8Array,
  parents: Uint8Array,
  deltas: Uint8Array,
  lengths: Uint8Array,
) {
  const count = readVarints(counts);
  const start = count();
  const postings = new Uint32Array(start + parents.length);
  postings[0] = start;
  for (let i = 1; i < start; i++) postings[i] = postings[i - 1] + count();
  if (!count.done() || postings[start - 1] !== postings.length)
    throw new Error("Invalid address counts");

  const read = readVarints(deltas);
  let id = 0;
  for (let i = 0; i < parents.length; i++) {
    if (parents[i]) continue;
    const value = read();
    id += (value >>> 1) ^ -(value & 1);
    postings[start + i] = id << 8;
  }
  const next = nextTownIds(lengths, postings, parents);
  id = 0;
  for (let i = 0; i < parents.length; i++) {
    if (!parents[i]) continue;
    const value = read() - 1;
    id = value < 0 ? next[id] : id + ((value >>> 1) ^ -(value & 1));
    if (id < 0) throw new Error("Invalid town reference");
    postings[start + i] = (id << 8) | parents[i];
  }
  if (!read.done()) throw new Error("Invalid address ID stream");
  return postings;
}

export function decodeAddressIndex(bytes: Uint8Array) {
  const {
    lengths: columns,
    duplicates,
    prefixes,
    alphabet,
    suffixes,
    counts,
    parents,
    deltas,
  } = unzipSync(bytes);
  const n = columns.length / fields.length;
  const lengths = new Uint8Array(columns.length);
  for (let j = 0; j < fields.length; j++) {
    for (let i = 0; i < n; i++)
      lengths[i * fields.length + j] = columns[j * n + i];
  }
  const postings = decodePostings(counts, parents, deltas, lengths);
  const shared = readVarints(prefixes);
  const text = decodeSuffixes(alphabet, suffixes);
  const starts = new Uint32Array(n + 1);
  const common = new Uint16Array(n);
  const owner = new Uint32Array(n);
  const last = new Uint8Array(n);
  let previousSize = 0;
  for (let i = 0; i < n; i++) {
    let size = 0;
    for (let j = 0; j < fields.length; j++) {
      const n = lengths[i * fields.length + j];
      size += n;
      if (n) last[i] = n;
    }
    const prefix = shared();
    if (prefix > previousSize || prefix > size)
      throw new Error("Invalid address prefix");
    common[i] = prefix;
    starts[i + 1] = starts[i] + size - prefix;
    previousSize = size;
    // 共通部分の末尾を実際に保存している行へ直接飛ぶ。参照ごとに共通長は必ず短くなる。
    if (prefix) {
      let row = i - 1;
      while (common[row] >= prefix) row = owner[row];
      owner[i] = row;
    }
  }
  if (!shared.done() || starts[n] !== text.length)
    throw new Error("Invalid address suffix stream");

  // 検索や表示に使う住所だけを、末尾から共通部分へたどって復元する。
  const cache = new Array<string>(n);
  function addressAt(id: number) {
    if (id < 0 || id >= n) throw new Error("Invalid address ID");
    const cached = cache[id];
    if (cached !== undefined) return cached;
    let address = text.slice(starts[id], starts[id + 1]);
    let row = id;
    while (common[row]) {
      const end = common[row];
      row = owner[row];
      address =
        text.slice(starts[row], starts[row] + end - common[row]) + address;
    }
    cache[id] = address;
    return address;
  }

  // 各キーの先頭候補から、親の長さと末尾の階層の長さで検索文字列を復元する。
  function keyAt(i: number) {
    const word = postings[postings[i]];
    const id = word >>> 8;
    const key = addressAt(id).slice(-((word & 255) + last[id]));
    // 数字を含まないキーでは数字幅・数字間ハイフンの置換を省く。
    return /[0-9０-９]/.test(key) ? normalizeAddressInput(key) : key.trim();
  }
  const size = postings[0] - 1;
  const search = ranges((q, upper, lo, hi: number = size) => {
    let first: string | undefined;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const key = keyAt(mid);
      if (key < q || (upper && key.startsWith(q))) lo = mid + 1;
      else {
        hi = mid;
        first = key;
      }
    }
    return [lo, first];
  });
  const aliases = new Map<number, number>();
  if (duplicates) {
    const read = readVarints(duplicates);
    while (!read.done()) aliases.set(read(), read());
  }
  function displayId(id: number) {
    return aliases.get(id) ?? id;
  }
  return { addressAt, displayId, lengths, postings, keyAt, search };
}
