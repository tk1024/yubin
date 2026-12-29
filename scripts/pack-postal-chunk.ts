import { deepStrictEqual } from "node:assert";
import { deflateSync } from "fflate";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import {
  type City,
  createPostalTable,
  type OldCode,
  type PostalText,
} from "../src/parse-chunk";
import type { Address, KenAllAddress } from "../src/types";
import { createSuffixEncoder } from "./pack-suffixes";
import { writeVarint } from "./varint";

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf16le");
}

// JISコードが同じでも表記や読みが異なる場合は、その行の値を優先する。
function cityDictionary(master: Map<string, City>) {
  const values: (string | City)[] = [];
  const readings: string[] = [];
  const ids = new Map<string, number>();
  function intern(row: Address) {
    const city: City = [row.jisCode, row.prefecture, row.city];
    const kana =
      row.source === "ken_all" ? [row.prefectureKana, row.cityKana] : [];
    const key = JSON.stringify([...city, ...kana]);
    const id = ids.get(key);
    if (id !== undefined) return id;
    ids.set(key, values.length);
    readings.push(...kana);
    const canonical = master.get(row.jisCode);
    const shared = canonical && city.every((s, i) => s === canonical[i]);
    return values.push(shared ? row.jisCode : city) - 1;
  }
  return { values, readings, intern };
}

function townKey(row: KenAllAddress) {
  return JSON.stringify([row.town, row.townKana]);
}

// 同一チャンク内の重複はdeflateが圧縮する。別チャンクで再利用できる文字数を優先する。
function commonTowns(groups: Map<string, Address[]>) {
  const stats = new Map<string, { row: KenAllAddress; count: number }>();
  for (const rows of groups.values()) {
    const seen = new Set<string>();
    for (const row of rows) {
      if (row.source !== "ken_all") continue;
      const key = townKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      const stat = stats.get(key);
      if (stat) stat.count++;
      else stats.set(key, { row, count: 1 });
    }
  }
  return [...stats.values()]
    .map(({ row, count }) => ({
      row,
      score: (count - 1) * (2 * row.town.length + row.townKana.length - 3),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3000)
    .map(({ row }) => row);
}

function packKana(strings: string[], symbols: Map<string, number>) {
  const kana: number[] = [];
  for (const s of strings) {
    for (let i = 0; i < s.length; i++) {
      const id = symbols.get(s[i]);
      if (id) kana.push(id);
      else kana.push(255, s.charCodeAt(i) & 255, s.charCodeAt(i) >>> 8);
    }
    kana.push(0);
  }
  return deflateSync(Uint8Array.from(kana));
}

function oldCode(row: Address): OldCode {
  if (row.oldPostalCode === `${row.postalCode.slice(0, 3)}  `) return 0;
  if (row.oldPostalCode === row.postalCode.slice(0, 5)) return 1;
  return row.oldPostalCode;
}

function packGroup(
  rows: Address[],
  master: Map<string, City>,
  symbols: Map<string, number>,
  common: Map<string, number>,
) {
  const cities = cityDictionary(master);
  const officeCities = cityDictionary(master);
  const deltas: number[] = [],
    oldCodes: OldCode[] = [],
    cityIds: number[] = [];
  const towns: PostalText[2] = [],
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
    const suffix = Number(row.postalCode.slice(2));
    if (row.source === "ken_all") {
      deltas.push(suffix - previous);
      previous = suffix;
      oldCodes.push(oldCode(row));
      cityIds.push(cities.intern(row));
      const id = common.get(townKey(row));
      towns.push(id ?? row.town);
      if (id === undefined) townKana.push(row.townKana);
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
      officeCityIds.push(officeCities.intern(row));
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
  const text: PostalText = [
    cities.values,
    oldCodes,
    towns,
    officeCities.values,
    officeOldCodes,
    postOffices,
  ];
  const header = Buffer.alloc(4);
  header.writeUInt32LE(4 + numbers.length);
  return {
    header,
    numbers: Buffer.from(numbers),
    text: JSON.stringify(text),
    kana: packKana([...cities.readings, ...townKana, ...namesKana], symbols),
  };
}

export function packPostalChunks(
  entries: Iterable<Address>,
  lookup: (size: number, code: string) => OfficeRow,
) {
  const master = new Map<string, City>();
  const freq = new Map<string, number>();
  const groups = new Map<string, Address[]>();
  for (const row of [...entries].sort(
    (a, b) => Number(a.postalCode) - Number(b.postalCode),
  )) {
    const prefix = row.postalCode.slice(0, 2);
    const rows = groups.get(prefix) ?? [];
    rows.push(row);
    groups.set(prefix, rows);
    if (row.source === "ken_all" && !master.has(row.jisCode)) {
      master.set(row.jisCode, [row.jisCode, row.prefecture, row.city]);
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
  const common = commonTowns(groups);
  const ids = new Map(common.map((row, i) => [townKey(row), i]));
  const chunks: Record<string, Uint8Array> = {
    common: deflateSync(json(common.map((row) => row.town))),
  };
  const kana: Record<string, Uint8Array> = {
    common: packKana(
      common.map((row) => row.townKana),
      symbols,
    ),
    alphabet: deflateSync(json(alphabet.join(""))),
  };
  const regions = new Map<string, Record<string, City>>();
  for (const [jis, city] of master) {
    const key = `c${jis.slice(0, 2)}`;
    const block = regions.get(key) ?? {};
    block[jis] = city;
    regions.set(key, block);
  }
  for (const [key, block] of regions) chunks[key] = deflateSync(json(block));
  const get = createPostalTable(
    (key) => chunks[key],
    lookup,
    (key) => kana[key],
  );
  // 住所の出現頻度を全国で集計し、各地域を同じ文字辞書で符号化する。
  const blocks = Array.from(groups, ([prefix, rows]) => ({
    prefix,
    rows,
    ...packGroup(rows, master, symbols, ids),
  }));
  const encoder = createSuffixEncoder(
    blocks.map((block) => block.text).join(""),
  );
  chunks.alphabet = deflateSync(encoder.alphabet);
  for (const block of blocks) {
    const { prefix, rows, header, numbers, text } = block;
    chunks[prefix] = deflateSync(
      Buffer.concat([header, numbers, encoder.encode(text)]),
    );
    kana[prefix] = block.kana;
    for (const row of rows) deepStrictEqual(get(row.postalCode), row);
  }
  return { chunks, kana };
}
