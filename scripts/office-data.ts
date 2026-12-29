import { deepStrictEqual } from "node:assert";
import { deflateSync } from "fflate";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import {
  decodeOfficeGroup,
  type OfficeColumns,
} from "../src/address/office-table";
import { joAlias } from "./hokkaido";
import { createSuffixEncoder } from "./pack-suffixes";
import { readJigyosyo } from "./postal-rows";

function serializeOfficeRows(rows: OfficeRow[]) {
  const columns: OfficeColumns = [[], [], [], [], {}];
  const [names, prefectures, addresses, deltas, aliases] = columns;
  let previous = 0;
  for (const [
    i,
    [name, prefecture, address, postalCode, alias],
  ] of rows.entries()) {
    names.push(name);
    prefectures.push(prefecture);
    addresses.push(address);
    const code = Number(postalCode);
    deltas.push(code - previous);
    previous = code;
    if (alias !== undefined) aliases[i] = alias;
  }
  return JSON.stringify(columns);
}

// 事業所名の長さごとに圧縮し、照合に必要な部分だけを展開する。
export function officeData(dir: string) {
  const groups = new Map<number, OfficeRow[]>();
  for (const {
    companyName,
    prefecture,
    city,
    town,
    streetAddress,
    postalCode,
  } of readJigyosyo(dir)) {
    const size = officeKey(companyName).length;
    if (!size || !city)
      throw new Error(`Missing office name or municipality: ${postalCode}`);
    const rows = groups.get(size) ?? [];
    const row: OfficeRow = [
      companyName,
      prefecture,
      city + town + streetAddress,
      postalCode,
    ];
    const alias = prefecture === "北海道" ? joAlias(town) : undefined;
    if (alias) row.push(city + alias + streetAddress);
    rows.push(row);
    groups.set(size, rows);
  }
  const chunks: Record<number, Uint8Array> = {};
  if (!groups.size) return chunks;

  // 長さ0の事業所名はないので、0番を全グループ共通の文字辞書に使う。
  const texts = Array.from(groups, ([size, rows]) => ({
    size,
    rows,
    text: serializeOfficeRows(rows),
  }));
  const { alphabet, encode } = createSuffixEncoder(
    texts.map(({ text }) => text).join(""),
  );
  chunks[0] = deflateSync(alphabet);
  for (const { size, rows, text } of texts) {
    const bytes = deflateSync(encode(text));
    const group = decodeOfficeGroup(bytes, alphabet);
    deepStrictEqual(
      Array.from({ length: group.length }, (_, i) => group.rowAt(i)),
      rows,
    );
    chunks[size] = bytes;
  }
  return chunks;
}
