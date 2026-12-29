import { unzipSync } from "fflate";
import { normalizeAddressInput } from "../normalize";
import { ranges } from "./front-coded";

export const fields = ["prefecture", "county", "city", "ward", "town"] as const;

function decodePostings(
  counts: Uint8Array,
  parents: Uint8Array,
  deltas: Uint8Array,
) {
  const offsets = new Uint32Array(
    counts.buffer,
    counts.byteOffset,
    counts.length / 4,
  );
  const postings = new Uint32Array(offsets.length + parents.length);
  postings.set(offsets);
  for (let i = 1; i < offsets.length; i++) postings[i] += postings[i - 1];

  let pos = 0,
    id = 0;
  for (let i = 0; i < parents.length; i++) {
    let value = 0,
      shift = 0,
      byte: number;
    do {
      byte = deltas[pos++];
      value |= (byte & 127) << shift;
      shift += 7;
    } while (byte >= 128);
    id += (value >>> 1) ^ -(value & 1);
    postings[offsets.length + i] = (id << 8) | parents[i];
  }
  if (pos !== deltas.length) throw new Error("Invalid address ID stream");
  return postings;
}

export function decodeAddressIndex(bytes: Uint8Array) {
  const { lengths, prefixes, suffixes, counts, parents, deltas } =
    unzipSync(bytes);
  const postings = decodePostings(counts, parents, deltas);
  const shared = new Uint16Array(
    prefixes.buffer,
    prefixes.byteOffset,
    prefixes.length / 2,
  );
  const text = new TextDecoder().decode(suffixes);
  const addresses: string[] = [];
  const last = new Uint8Array(shared.length);
  let previous = "",
    pos = 0;
  for (let i = 0; i < shared.length; i++) {
    let size = 0;
    for (let j = 0; j < fields.length; j++) {
      const n = lengths[i * fields.length + j];
      size += n;
      if (n) last[i] = n;
    }
    const end = pos + size - shared[i];
    previous = previous.slice(0, shared[i]) + text.slice(pos, end);
    addresses.push(previous);
    pos = end;
  }
  if (pos !== text.length) throw new Error("Invalid address suffix stream");

  // 各キーの先頭候補から、親の長さと末尾の階層の長さで検索文字列を復元する。
  function keyAt(i: number) {
    const word = postings[postings[i]];
    const id = word >>> 8;
    const key = addresses[id].slice(-((word & 255) + last[id]));
    // 数字を含まないキーでは数字幅・数字間ハイフンの置換を省く。
    return /[0-9０-９]/.test(key) ? normalizeAddressInput(key) : key.trim();
  }
  const size = postings[0] - 1;
  const search = ranges((q, upper) => {
    let lo = 0,
      hi = size;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const key = keyAt(mid);
      if (key < q || (upper && key.startsWith(q))) lo = mid + 1;
      else hi = mid;
    }
    return [lo, lo === size ? undefined : keyAt(lo)];
  });
  return { addresses, lengths, postings, keyAt, search };
}
