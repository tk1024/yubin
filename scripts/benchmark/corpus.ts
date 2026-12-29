import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { normalizeAddressInput } from "../../src/normalize";
import type { Search } from "./types";

type Posting = [addressId: number, parentLength: number];
export type Payload = { addresses: string[]; postings: Uint32Array };

// 町名までの表示を共有し、各階層から始まる検索キーを登録する。
export async function corpus(file: string) {
  const ids = new Map<string, number>();
  const groups = new Map<string, Posting[]>();
  const lines = createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  });
  let towns = 0;
  for await (const line of lines) {
    const row = JSON.parse(line);
    if (row.source !== "town") continue;
    towns++;
    const parts: string[] = [
      row.prefecture,
      row.county,
      row.city,
      row.ward,
      row.town,
    ].filter(Boolean);
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth);
      const id = path.join("\0");
      if (ids.has(id)) continue;
      const addressId = ids.size;
      ids.set(id, addressId);
      for (let i = 0; i < depth; i++) {
        const key = normalizeAddressInput(path.slice(i).join(""));
        const parentLength =
          key.length - normalizeAddressInput(path[depth - 1]).length;
        const rows = groups.get(key) ?? [];
        rows.push([addressId, parentLength]);
        groups.set(key, rows);
      }
    }
  }
  const keys = [...groups.keys()].sort();
  // 先頭に各キーの開始位置と終端を置き、続けて住所IDと親の文字数を格納。
  const postings = new Uint32Array(
    keys.length +
      1 +
      [...groups.values()].reduce((sum, rows) => sum + rows.length, 0),
  );
  let cursor = keys.length + 1;
  keys.forEach((key, i) => {
    postings[i] = cursor;
    for (const [id, parent] of groups.get(key) ?? []) {
      if (id >= 2 ** 24 || parent >= 256) throw new Error("Posting overflow");
      postings[cursor++] = (id << 8) | parent;
    }
  });
  postings[keys.length] = cursor;
  const addresses = [...ids.keys()].map((id) => id.split("\0").join(""));
  return { towns, keys, payload: { addresses, postings } };
}

export function suggest(
  search: Search,
  data: Payload,
  input: string,
  limit = 20,
) {
  const q = normalizeAddressInput(input);
  const result = new Map<string, boolean>();
  if (!q) return result;
  const [start, end, exact] = search(q);
  for (let i = start; i < end; i++) {
    const { postings } = data;
    for (let j = postings[i]; j < postings[i + 1]; j++) {
      const id = postings[j] >>> 8;
      const parent = postings[j] & 255;
      // 「中央区」で全町名を表示せず、次の文字が入ってから配下を返す。
      if (q.length <= parent) continue;
      const address = data.addresses[id];
      if (!result.has(address)) result.set(address, exact && i === start);
      if (result.size === limit) return result;
    }
  }
  return result;
}
