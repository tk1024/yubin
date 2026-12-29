import { unzipSync } from "fflate";
import { normalizeAddressInput } from "../normalize";
import { frontCoded, type Search } from "./front-coded";

const fields = ["prefecture", "county", "city", "ward", "town"] as const;
type Level = (typeof fields)[number];
type Item = Record<Level, string> & {
  address: string;
  level: Level;
  match: "exact" | "prefix";
};
type Options = { offset?: number; limit?: number };

export function* matches(search: Search, postings: Uint32Array, q: string) {
  if (!q) return;
  const [start, end, exact] = search(q);
  for (let i = start; i < end; i++) {
    for (let j = postings[i]; j < postings[i + 1]; j++) {
      // 親の末尾までしか入力されていない間は子を候補に含めない。
      const packed = postings[j];
      if (q.length > (packed & 255))
        yield { id: packed >>> 8, exact: exact && i === start };
    }
  }
}

export function createAddressSearch(bytes: Uint8Array) {
  const { keys, labels, postings: packed, lengths } = unzipSync(bytes);
  const search = frontCoded.decode(keys);
  const addresses: string[] = JSON.parse(new TextDecoder().decode(labels));
  const postings = new Uint32Array(
    packed.buffer,
    packed.byteOffset,
    packed.length / 4,
  );
  for (let i = 1; i < postings[0]; i++) postings[i] += postings[i - 1];

  function item(id: number, exact: boolean): Item {
    const address = addresses[id];
    const result: Item = {
      address,
      match: exact ? "exact" : "prefix",
      level: "prefecture",
      prefecture: "",
      county: "",
      city: "",
      ward: "",
      town: "",
    };
    let pos = 0;
    for (const [i, field] of fields.entries()) {
      const n = lengths[id * fields.length + i];
      if (n) result.level = field;
      result[field] = address.slice(pos, pos + n);
      pos += n;
    }
    return result;
  }

  return (input: string, { offset = 0, limit = 20 }: Options = {}) => {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new RangeError("Invalid address search limit or offset");
    const q = normalizeAddressInput(input);
    // 完全一致は先頭キーだけ。前方一致はキーをまたぐので登録順に戻す。
    const exactIds: number[] = [],
      prefixIds: number[] = [];
    const seen = new Set<string>();
    for (const { id, exact } of matches(search, postings, q)) {
      const address = addresses[id];
      if (seen.has(address)) continue;
      seen.add(address);
      (exact ? exactIds : prefixIds).push(id);
    }
    prefixIds.sort((a, b) => a - b);
    const items = exactIds
      .concat(prefixIds)
      .slice(offset, offset + limit)
      .map((id, i) => item(id, offset + i < exactIds.length));
    return { items, hasMore: seen.size > offset + limit };
  };
}
