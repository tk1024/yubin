import { readVarints } from "../varint";
import { type OfficeRow, officeKey } from "./office-key";
import { decodeSuffixes } from "./suffixes";

// 可変長整数、行ごとの1バイト列（住所の共通長・郵便番号の末尾・社名の参照）、文字辞書の順。
export function decodeOfficeRows(bytes: Uint8Array): OfficeRow[] {
  if (bytes.length < 8) throw new Error("Invalid office header");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const start = 8 + header.getUint32(0, true);
  const read = readVarints(bytes.subarray(8, start));
  const count = read();
  const regions = read();
  const aliases = read();
  const alphabet = start + 3 * count;
  const text = alphabet + header.getUint32(4, true);
  if (text > bytes.length || !regions || regions > count || aliases > count)
    throw new Error("Invalid office header");

  const runs = Array.from({ length: regions }, read);
  const edits = Array.from({ length: aliases }, () => [read(), read(), read()]);
  const prefixes = bytes.subarray(start, start + count);
  const endings = bytes.subarray(start + count, start + 2 * count);
  const references = bytes.subarray(start + 2 * count, alphabet);
  const words = decodeSuffixes(
    bytes.subarray(alphabet, text),
    bytes.subarray(text),
  ).split("\n");
  // 都道府県・別名の差分・社名・住所の前半と後半を列ごとにまとめている。
  const names = regions + aliases;
  const towns = names + count;
  const streets = towns + count;
  if (words.pop() !== "" || words.length !== streets + count)
    throw new Error("Invalid office text");

  const rows: OfficeRow[] = [];
  let region = 0;
  let edit = 0;
  let high = 0;
  let address = "";
  for (let i = 0; i < count; i++) {
    const delta = read();
    high += (delta >>> 1) ^ -(delta & 1);
    const code = high * 100 + endings[i];
    if (
      prefixes[i] > address.length ||
      high < 0 ||
      high > 99999 ||
      endings[i] > 99
    )
      throw new Error("Invalid office row");
    address =
      address.slice(0, prefixes[i]) + words[towns + i] + words[streets + i];
    const offset = references[i] & 15;
    const end = offset + (references[i] >> 4);
    if (end > address.length || !runs[region])
      throw new Error("Invalid office reference");
    const name = address.slice(offset, end) + words[names + i];
    const row: OfficeRow = [
      name,
      words[region],
      address,
      String(code).padStart(7, "0"),
    ];
    if (edits[edit]?.[0] === i) {
      const [, start, length] = edits[edit];
      if (start + length > address.length)
        throw new Error("Invalid office alias");
      row.push(
        address.slice(0, start) +
          words[regions + edit] +
          address.slice(start + length),
      );
      edit++;
    }
    rows.push(row);
    if (--runs[region] === 0) region++;
  }
  if (!read.done() || region !== regions || edit !== aliases)
    throw new Error("Invalid office columns");
  return rows;
}

// 展開済みの行を共有し、検索方向ごとの索引は使うときに初めて作る。
export function createOfficeTable(load: () => Uint8Array) {
  let rows: OfficeRow[] | undefined;
  let byCode: Map<number, Map<number, OfficeRow>> | undefined;
  let names: Map<string, OfficeRow[]> | undefined;

  function lookup(size: number, postalCode: string): OfficeRow {
    if (!byCode) {
      rows ??= decodeOfficeRows(load());
      byCode = new Map();
      // 同じ長さの社名と同じ番号が複数ある場合はCSVの最後の行を採用する。
      for (const row of rows) {
        const length = officeKey(row[0]).length;
        let group = byCode.get(length);
        if (!group) {
          group = new Map();
          byCode.set(length, group);
        }
        group.set(Number(row[3]), row);
      }
    }
    const row = byCode.get(size)?.get(Number(postalCode));
    if (!row)
      throw new Error(`Invalid office reference: ${size}/${postalCode}`);
    return row;
  }

  function byName(name: string): OfficeRow[] {
    const key = officeKey(name);
    if (!key) return [];
    if (!names) {
      rows ??= decodeOfficeRows(load());
      names = new Map();
      for (const row of rows) {
        const label = officeKey(row[0]);
        const entries = names.get(label) ?? [];
        entries.push(row);
        names.set(label, entries);
      }
    }
    return names.get(key) ?? [];
  }

  return { lookup, byName };
}
