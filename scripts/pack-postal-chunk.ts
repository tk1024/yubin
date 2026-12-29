import { deepStrictEqual } from "node:assert";
import { deflateSync } from "fflate";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import {
  type City,
  type CityWithKana,
  createPostalTable,
  type OldCode,
  type PostalText,
} from "../src/parse-chunk";
import type { Address } from "../src/types";
import { writeVarint } from "./varint";

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf16le");
}

// JISコードが同じでも表記や読みが異なる場合は、その行の値を優先する。
function cityDictionary<T extends City | CityWithKana>(
  master: Map<string, CityWithKana>,
) {
  const values: (string | T)[] = [];
  const ids = new Map<string, number>();
  function intern(city: T) {
    const key = JSON.stringify(city);
    const id = ids.get(key);
    if (id !== undefined) return id;
    ids.set(key, values.length);
    const canonical = master.get(city[0]);
    const shared = canonical && city.every((s, i) => s === canonical[i]);
    return values.push(shared ? city[0] : city) - 1;
  }
  return { values, intern };
}

function oldCode(row: Address): OldCode {
  if (row.oldPostalCode === `${row.postalCode.slice(0, 3)}  `) return 0;
  if (row.oldPostalCode === row.postalCode.slice(0, 5)) return 1;
  return row.oldPostalCode;
}

function packGroup(
  rows: Address[],
  master: Map<string, CityWithKana>,
  symbols: Map<string, number>,
) {
  const cities = cityDictionary<CityWithKana>(master);
  const officeCities = cityDictionary<City>(master);
  const deltas: number[] = [],
    oldCodes: OldCode[] = [],
    cityIds: number[] = [];
  const towns: string[] = [],
    townKana: string[] = [],
    flags: number[] = [];
  const officeDeltas: number[] = [],
    officeOldCodes: OldCode[] = [],
    officeCityIds: number[] = [];
  const townLengths: number[] = [],
    nameLengths: number[] = [];
  const namesKana: string[] = [],
    postOffices: string[] = [],
    codeTypes: number[] = [];
  let previous = 0,
    previousOffice = 0;
  for (const row of rows) {
    const suffix = Number(row.postalCode.slice(3));
    if (row.source === "ken_all") {
      deltas.push(suffix - previous);
      previous = suffix;
      oldCodes.push(oldCode(row));
      cityIds.push(
        cities.intern([
          row.jisCode,
          row.prefecture,
          row.city,
          row.prefectureKana,
          row.cityKana,
        ]),
      );
      towns.push(row.town);
      townKana.push(row.townKana);
      flags.push(
        Number(row.multiPostalCode) |
          (Number(row.koazabanchi) << 1) |
          (Number(row.chome) << 2) |
          (Number(row.multiTown) << 3),
      );
    } else {
      officeDeltas.push(suffix - previousOffice);
      previousOffice = suffix;
      officeOldCodes.push(oldCode(row));
      officeCityIds.push(
        officeCities.intern([row.jisCode, row.prefecture, row.city]),
      );
      townLengths.push(row.town.length);
      nameLengths.push(officeKey(row.companyName).length);
      namesKana.push(row.companyNameKana);
      postOffices.push(row.postOffice);
      codeTypes.push(row.codeType);
    }
  }
  const numbers: number[] = [];
  for (const column of [
    deltas,
    cityIds,
    flags,
    officeDeltas,
    officeCityIds,
    townLengths,
    nameLengths,
    codeTypes,
  ]) {
    for (const n of column) writeVarint(numbers, n);
  }
  const kana: number[] = [];
  for (const s of [...townKana, ...namesKana]) {
    for (let i = 0; i < s.length; i++) {
      const id = symbols.get(s[i]);
      if (id) kana.push(id);
      else kana.push(255, s.charCodeAt(i) & 255, s.charCodeAt(i) >>> 8);
    }
    kana.push(0);
  }
  const text: PostalText = [
    cities.values,
    oldCodes,
    towns,
    officeCities.values,
    officeOldCodes,
    postOffices,
  ];
  // 先頭8バイトに読みと文字列の各セクションの開始位置を置く。行数は町域・郵便局の件数から得る。
  const strings = json(text);
  const bytes = new Uint8Array(
    8 + numbers.length + kana.length + strings.length,
  );
  const header = new DataView(bytes.buffer);
  header.setUint32(0, 8 + numbers.length, true);
  header.setUint32(4, 8 + numbers.length + kana.length, true);
  bytes.set(numbers, 8);
  bytes.set(kana, 8 + numbers.length);
  bytes.set(strings, 8 + numbers.length + kana.length);
  return deflateSync(bytes);
}

export function packPostalChunks(
  entries: Iterable<Address>,
  lookup: (size: number, code: string) => OfficeRow,
) {
  const master = new Map<string, CityWithKana>();
  const freq = new Map<string, number>();
  const groups = new Map<string, Address[]>();
  for (const row of [...entries].sort(
    (a, b) => Number(a.postalCode) - Number(b.postalCode),
  )) {
    const prefix = row.postalCode.slice(0, 3);
    const rows = groups.get(prefix) ?? [];
    rows.push(row);
    groups.set(prefix, rows);
    if (row.source === "ken_all" && !master.has(row.jisCode)) {
      master.set(row.jisCode, [
        row.jisCode,
        row.prefecture,
        row.city,
        row.prefectureKana,
        row.cityKana,
      ]);
    }
    const s = row.source === "ken_all" ? row.townKana : row.companyNameKana;
    for (let i = 0; i < s.length; i++)
      freq.set(s[i], (freq.get(s[i]) ?? 0) + 1);
  }
  const alphabet = [...freq]
    .sort(([a, x], [b, y]) => y - x || a.charCodeAt(0) - b.charCodeAt(0))
    .slice(0, 254)
    .map(([c]) => c);
  const symbols = new Map(alphabet.map((c, i) => [c, i + 1]));
  const chunks: Record<string, Uint8Array> = {
    kana: deflateSync(json(alphabet.join(""))),
  };
  const regions = new Map<string, Record<string, CityWithKana>>();
  for (const [jis, city] of master) {
    const key = `c${jis.slice(0, 2)}`;
    const block = regions.get(key) ?? {};
    block[jis] = city;
    regions.set(key, block);
  }
  for (const [key, block] of regions) chunks[key] = deflateSync(json(block));
  const get = createPostalTable((key) => chunks[key], lookup);
  for (const [prefix, rows] of groups) {
    chunks[prefix] = packGroup(rows, master, symbols);
    for (const row of rows) deepStrictEqual(get(row.postalCode), row);
  }
  return chunks;
}
