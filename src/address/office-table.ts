import { inflateSync } from "fflate";
import { type OfficeRow, officeKey } from "./office-key";
import { decodeSuffixes } from "./suffixes";

export type OfficeColumns = [
  names: string[],
  prefectures: string[],
  addresses: string[],
  postalCodeDeltas: number[],
  aliases: Record<number, string>,
];

export function decodeOfficeGroup(bytes: Uint8Array, alphabet: Uint8Array) {
  const [names, prefectures, addresses, codes, aliases]: OfficeColumns =
    JSON.parse(decodeSuffixes(alphabet, inflateSync(bytes)));
  for (let i = 1; i < codes.length; i++) codes[i] += codes[i - 1];

  // 順引きの1件のために同じ長さの全社名の行や検索索引を作らない。
  const rows: OfficeRow[] = [];
  function rowAt(i: number): OfficeRow {
    if (rows[i]) return rows[i];
    const row: OfficeRow = [
      names[i],
      prefectures[i],
      addresses[i],
      String(codes[i]).padStart(7, "0"),
    ];
    if (aliases[i] !== undefined) row.push(aliases[i]);
    rows[i] = row;
    return row;
  }
  let byCode: Map<number, number> | undefined;
  let byName: Map<string, OfficeRow[]> | undefined;
  function lookup(code: number) {
    if (!byCode) {
      byCode = new Map();
      // 同じ番号が複数ある場合はCSVの最後の行を採用する。
      for (let i = 0; i < codes.length; i++) byCode.set(codes[i], i);
    }
    const i = byCode.get(code);
    return i === undefined ? undefined : rowAt(i);
  }
  function find(key: string) {
    if (!byName) {
      byName = new Map();
      for (let i = 0; i < names.length; i++) {
        const label = officeKey(names[i]);
        const entries = byName.get(label) ?? [];
        entries.push(rowAt(i));
        byName.set(label, entries);
      }
    }
    return byName.get(key) ?? [];
  }
  return { lookup, find, rowAt, length: names.length };
}

// 展開済みの行を共有し、検索方向ごとの索引は使うときに初めて作る。
export function createOfficeTable(
  chunk: (key: string) => Uint8Array | undefined,
) {
  const cache = new Map<number, ReturnType<typeof decodeOfficeGroup>>();
  let alphabet: Uint8Array | undefined;
  function groupFor(size: number) {
    if (!size) return;
    let group = cache.get(size);
    if (!group) {
      const bytes = chunk(String(size));
      if (!bytes) return;
      if (!alphabet) {
        const dict = chunk("0");
        if (!dict) throw new Error("Missing office alphabet");
        alphabet = inflateSync(dict);
      }
      group = decodeOfficeGroup(bytes, alphabet);
      cache.set(size, group);
    }
    return group;
  }

  function lookup(size: number, postalCode: string): OfficeRow {
    const row = groupFor(size)?.lookup(Number(postalCode));
    if (!row)
      throw new Error(`Invalid office reference: ${size}/${postalCode}`);
    return row;
  }

  function byName(name: string): OfficeRow[] {
    const key = officeKey(name);
    return groupFor(key.length)?.find(key) ?? [];
  }
  return { lookup, byName };
}
