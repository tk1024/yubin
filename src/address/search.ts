import { normalizeAddressInput } from "../normalize";
import { decodeAddressIndex, fields } from "./compact";
import type { Search } from "./front-coded";

export type SuggestLevel = (typeof fields)[number];
export type SuggestItem = Record<SuggestLevel, string> & {
  address: string;
  level: SuggestLevel;
  match: "exact" | "prefix";
};
export type SuggestOptions = {
  /** 先頭から読み飛ばす件数。既定は0。 */
  offset?: number;
  /** 取得する最大件数。既定は20。 */
  limit?: number;
};
export type SuggestResult = { items: SuggestItem[]; hasMore: boolean };

// キー単位の検索範囲を、完全一致・前方一致の境界を含む候補列の範囲へ変換する。
export function postingRange(search: Search, postings: Uint32Array, q: string) {
  const [start, end, exact] = search(q);
  return [
    postings[start],
    postings[exact ? start + 1 : start],
    postings[end],
  ] as const;
}

function decode(bytes: Uint8Array) {
  const { search, displayId, addressAt, lengths, postings } =
    decodeAddressIndex(bytes);

  function item(id: number, exact: boolean): SuggestItem {
    const address = addressAt(id);
    const result: SuggestItem = {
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

  return {
    search,
    postings,
    displayId,
    addressAt,
    item,
    size: lengths.length / fields.length,
  };
}

export function createAddressSearch(source: Uint8Array | (() => Uint8Array)) {
  let cache: ReturnType<typeof decode> | undefined;
  function getDictionary() {
    cache ??= decode(typeof source === "function" ? source() : source);
    return cache;
  }

  // 1住所につき各1ビット。逆引きだけで使う辞書には確保しない。
  let seen: Uint32Array | undefined;
  let prefixes: Uint32Array | undefined;
  // 32ワードごとに空でない位置を記録し、少数の町域が全国に散るときも空の区間を飛ばす。
  let occupied: Uint32Array | undefined;
  function suggest(
    input: string,
    { offset = 0, limit = 20 }: SuggestOptions = {},
  ): SuggestResult {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new RangeError("Invalid address search limit or offset");
    const q = normalizeAddressInput(input);
    if (!q) return { items: [], hasMore: false };
    const { search, postings, displayId, item, size } = getDictionary();
    const [start, prefix, stop] = postingRange(search, postings, q);
    const items: SuggestItem[] = [];
    if (start === stop) return { items, hasMore: false };
    seen ??= new Uint32Array(Math.ceil(size / 32));
    prefixes ??= new Uint32Array(seen.length);
    occupied ??= new Uint32Array(Math.ceil(prefixes.length / 32));
    occupied.fill(0);
    seen.fill(0);
    prefixes.fill(0);
    let count = 0;
    let position = 0;
    for (let i = start; i < stop; i++) {
      const packed = postings[i];
      // 親の末尾までしか入力されていない間は子を候補に含めない。
      if (q.length <= (packed & 255)) continue;
      const id = packed >>> 8;
      const key = displayId(id);
      const mask = 1 << (key & 31);
      if (seen[key >>> 5] & mask) continue;
      seen[key >>> 5] |= mask;
      count++;
      // 完全一致でページが埋まったら、次の異なる住所で確定する。
      if (items.length === limit) return { items, hasMore: true };
      if (i < prefix) {
        if (position++ >= offset) items.push(item(id, true));
        continue;
      }
      // 同じ表示住所でも、階層は最初に見つけた候補のものを残す。
      const word = id >>> 5;
      prefixes[word] |= 0x80000000 >>> (id & 31);
      occupied[word >>> 5] |= 0x80000000 >>> (word & 31);
    }
    // 前方一致は複数キーにまたがる。上位ビットから読むと登録順になる。
    for (let i = 0; i < occupied.length && items.length < limit; i++) {
      let words = occupied[i];
      while (words && items.length < limit) {
        const index = Math.clz32(words);
        words ^= 0x80000000 >>> index;
        const word = i * 32 + index;
        let bits = prefixes[word];
        while (bits && items.length < limit) {
          const bit = Math.clz32(bits);
          bits ^= 0x80000000 >>> bit;
          if (position++ >= offset) items.push(item(word * 32 + bit, false));
        }
      }
    }
    return { items, hasMore: count > offset + limit };
  }
  return { suggest, getDictionary };
}
