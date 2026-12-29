import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { normalizeAddressInput } from "../src/normalize";

type Posting = [addressId: number, parentLength: number];
export type Payload = { addresses: string[]; postings: Uint32Array };

type Town = Record<"prefecture" | "county" | "city" | "ward" | "town", string>;

export async function* jsonTowns(file: string): AsyncGenerator<Town> {
  const stream = createReadStream(file);
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let towns = 0;
  let expected: number | undefined;
  try {
    for await (const line of lines) {
      const row = JSON.parse(line);
      if (row.source === "manifest") expected = row.counts?.town;
      if (row.source !== "town") continue;
      towns++;
      yield row;
    }
  } finally {
    stream.destroy();
  }
  if (towns && expected !== towns)
    throw new Error(`${file}: missing or inconsistent town manifest`);
}

export function corpus(file: string) {
  return buildCorpus(jsonTowns(file));
}

// 町名までの表示を共有し、各階層から始まる検索キーを登録する。
export async function buildCorpus(rows: AsyncIterable<Town> | Iterable<Town>) {
  const ids = new Set<string>();
  const groups = new Map<string, Posting[]>();
  let towns = 0;
  for await (const row of rows) {
    towns++;
    const parts: string[] = [
      row.prefecture,
      row.county,
      row.city,
      row.ward,
      row.town,
    ];
    for (let depth = 0; depth < parts.length; depth++) {
      const part = parts[depth];
      if (!part) continue;
      if (part.length > 255) throw new Error("Address length overflow");
      // 空の郡・区も境界を残す。東京都中央区の「中央区」は市区町村欄。
      const path = parts.slice(0, depth + 1);
      const id = path.join("\0");
      if (ids.has(id)) continue;
      const addressId = ids.size;
      ids.add(id);
      const length = normalizeAddressInput(part).length;
      for (let i = 0; i <= depth; i++) {
        if (!path[i]) continue;
        const key = normalizeAddressInput(path.slice(i).join(""));
        const rows = groups.get(key) ?? [];
        rows.push([addressId, key.length - length]);
        groups.set(key, rows);
      }
    }
  }
  if (!ids.size) throw new Error("empty address dictionary");
  const keys = [...groups.keys()].sort();
  // 先頭に各キーの開始位置と終端を置き、続けて住所IDと親の文字数を格納。
  const size =
    keys.length +
    1 +
    [...groups.values()].reduce((sum, rows) => sum + rows.length, 0);
  if (size >= 2 ** 32) throw new Error("Posting offset overflow");
  const postings = new Uint32Array(size);
  let cursor = keys.length + 1;
  keys.forEach((key, i) => {
    postings[i] = cursor;
    for (const [id, parent] of groups.get(key) ?? []) {
      if (id >= 2 ** 24 || parent >= 256) throw new Error("Posting overflow");
      postings[cursor++] = (id << 8) | parent;
    }
  });
  postings[keys.length] = cursor;
  // 住所IDごとに都道府県・郡・市区町村・政令市の区・町名のUTF-16長を記録。
  const lengths = new Uint8Array(ids.size * 5);
  const addresses = Array.from(ids, (id, index) => {
    const parts = id.split("\0");
    parts.forEach((part, i) => {
      lengths[index * 5 + i] = part.length;
    });
    return parts.join("");
  });
  return { towns, keys, payload: { addresses, postings }, lengths };
}
