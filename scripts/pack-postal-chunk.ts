import { deepStrictEqual } from "node:assert";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import { createPostalTable } from "../src/parse-chunk";
import { createPostalBlocks } from "../src/postal-columns";
import * as format from "../src/postal-format";
import type { Address, KenAllAddress } from "../src/types";
import { createSuffixEncoder } from "./pack-suffixes";
import { writeVarint } from "./varint";

// 表記や読みが異なる自治体は、同じJISコードでも別のIDを割り当てる。
function cityDictionary(
  master: Map<string, format.City>,
  label: (s: string) => number,
) {
  const refs: number[] = [];
  const readings: string[] = [];
  const ids = new Map<string, number>();
  function intern(row: Address) {
    const city: format.City = [row.jisCode, row.prefecture, row.city];
    const kana =
      row.source === "ken_all" ? [row.prefectureKana, row.cityKana] : [];
    const key = JSON.stringify([...city, ...kana]);
    const id = ids.get(key);
    if (id !== undefined) return id;
    ids.set(key, ids.size);
    readings.push(...kana);
    const canonical = master.get(row.jisCode);
    if (canonical && city.every((s, i) => s === canonical[i])) {
      writeVarint(refs, Number(row.jisCode) + 1);
    } else {
      writeVarint(refs, 0);
      for (const s of city) writeVarint(refs, label(s));
    }
    return ids.size - 1;
  }
  return { refs, readings, intern };
}

function townKey(row: KenAllAddress) {
  return JSON.stringify([row.town, row.townKana]);
}

// 読みも一致する町域のうち、異なる地域で再利用できる文字数を優先する。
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

function encodeReadings(strings: string[], symbols: Map<string, number>) {
  const kana: number[] = [];
  for (const s of strings) {
    for (let i = 0; i < s.length; i++) {
      const id = symbols.get(s[i]);
      if (id) kana.push(id);
      else
        kana.push(
          format.KANA_ESCAPE,
          s.charCodeAt(i) & 255,
          s.charCodeAt(i) >>> 8,
        );
    }
    kana.push(format.KANA_END);
  }
  return Uint8Array.from(kana);
}

function townDelta(edits: number[], prev: string, town: string) {
  let prefix = 0,
    suffix = 0;
  const min = Math.min(prev.length, town.length);
  while (prefix < min && prev[prefix] === town[prefix]) prefix++;
  while (
    prefix + suffix < min &&
    prev[prev.length - 1 - suffix] === town[town.length - 1 - suffix]
  )
    suffix++;
  const length = town.length - prefix - suffix;
  const { LITERAL_MAX, PREFIX_MAX, SUFFIX_MAX } = format;
  const copied =
    Math.min(prefix, PREFIX_MAX) +
    (PREFIX_MAX + 1) * Math.min(suffix, SUFFIX_MAX);
  writeVarint(
    edits,
    1 + Math.min(length, LITERAL_MAX) + (LITERAL_MAX + 1) * copied,
  );
  if (length >= LITERAL_MAX) writeVarint(edits, length - LITERAL_MAX);
  if (prefix >= PREFIX_MAX) writeVarint(edits, prefix - PREFIX_MAX);
  if (suffix >= SUFFIX_MAX) writeVarint(edits, suffix - SUFFIX_MAX);
  return town.slice(prefix, town.length - suffix);
}

function labelLengths(labels: string[]) {
  const lengths: number[] = [];
  for (const label of labels) writeVarint(lengths, label.length);
  return Uint8Array.from(lengths);
}

function packGroup(
  rows: Address[],
  symbols: Map<string, number>,
  common: Map<string, number>,
  master: Map<string, format.City>,
) {
  // 標準形でない旧番号も、先頭のゼロや末尾の空白を含めそのまま保存する。
  const labels = new Map<string, number>();
  function label(s: string) {
    const id = labels.get(s);
    if (id !== undefined) return id;
    labels.set(s, labels.size);
    return labels.size - 1;
  }
  function oldCode(row: Address) {
    if (row.oldPostalCode === `${row.postalCode.slice(0, 3)}  `)
      return format.OLD_PREFIX_3;
    if (row.oldPostalCode === row.postalCode.slice(0, 5))
      return format.OLD_PREFIX_5;
    return 2 + label(row.oldPostalCode);
  }
  const cities = cityDictionary(master, label);
  const officeCities = cityDictionary(master, label);
  const codes: number[] = [],
    oldCodes: number[] = [],
    cityIds: number[] = [];
  const townEdits: number[] = [],
    commonIds: number[] = [],
    townText: string[] = [],
    townKana: string[] = [],
    flags: number[] = [];
  const officeCodes: number[] = [],
    officeOldCodes: number[] = [],
    officeCityIds: number[] = [];
  const townLengths: number[] = [],
    nameLengths: number[] = [];
  const namesKana: string[] = [],
    postOffices: number[] = [],
    codeTypes: number[] = [];
  let previous = 0,
    previousOffice = 0,
    previousTown = "";
  for (const row of rows) {
    const suffix = Number(row.postalCode.slice(2));
    if (row.source === "ken_all") {
      writeVarint(codes, suffix - previous);
      previous = suffix;
      writeVarint(oldCodes, oldCode(row));
      writeVarint(cityIds, cities.intern(row));
      const id = common.get(townKey(row));
      if (id === undefined) {
        townText.push(townDelta(townEdits, previousTown, row.town));
        previousTown = row.town;
        townKana.push(row.townKana);
      } else {
        writeVarint(townEdits, 0);
        writeVarint(commonIds, id);
      }
      flags.push(
        (row.multiPostalCode ? format.MULTI_POSTAL_CODE : 0) |
          (row.koazabanchi ? format.KOAZABANCHI : 0) |
          (row.chome ? format.CHOME : 0) |
          (row.multiTown ? format.MULTI_TOWN : 0),
      );
    } else {
      writeVarint(officeCodes, suffix - previousOffice);
      previousOffice = suffix;
      writeVarint(officeOldCodes, oldCode(row));
      writeVarint(officeCityIds, officeCities.intern(row));
      writeVarint(townLengths, row.town.length);
      writeVarint(nameLengths, officeKey(row.companyName).length);
      namesKana.push(row.companyNameKana);
      writeVarint(postOffices, label(row.postOffice));
      codeTypes.push(row.codeType);
    }
  }
  const names = [...labels.keys()];
  return {
    cities: Uint8Array.from(cities.refs),
    officeCities: Uint8Array.from(officeCities.refs),
    codes: Uint8Array.from(codes),
    oldCodes: Uint8Array.from(oldCodes),
    cityIds: Uint8Array.from(cityIds),
    flags: Uint8Array.from(flags),
    officeCodes: Uint8Array.from(officeCodes),
    officeOldCodes: Uint8Array.from(officeOldCodes),
    officeCityIds: Uint8Array.from(officeCityIds),
    townLengths: Uint8Array.from(townLengths),
    nameLengths: Uint8Array.from(nameLengths),
    postOffices: Uint8Array.from(postOffices),
    codeTypes: Uint8Array.from(codeTypes),
    labelLengths: labelLengths(names),
    labels: names.join(""),
    townEdits: Uint8Array.from(townEdits),
    commonIds: Uint8Array.from(commonIds),
    townText: townText.join(""),
    townsKana: encodeReadings([...cities.readings, ...townKana], symbols),
    officesKana: encodeReadings(namesKana, symbols),
  };
}

function packColumns(
  common: string[],
  master: Map<string, format.City>,
  blocks: Map<string, ReturnType<typeof packGroup>>,
): Uint8Array {
  // JISコードは都道府県ごとに整列して下3桁の差分だけを保存する。
  const regions = new Map<
    string,
    { names: string[]; codes: number[]; previous: number }
  >();
  for (const [jis, prefecture, city] of [...master.values()].sort(
    (a, b) => Number(a[0]) - Number(b[0]),
  )) {
    const key = jis.slice(0, 2);
    const region = regions.get(key) ?? { names: [], codes: [], previous: 0 };
    const code = Number(jis.slice(2));
    writeVarint(region.codes, code - region.previous);
    region.previous = code;
    region.names.push(prefecture, city);
    regions.set(key, region);
  }
  const groups = [...blocks.values()];
  const { alphabet, encode } = createSuffixEncoder(
    [
      ...common,
      ...[...regions.values()].flatMap((r) => r.names),
      ...groups.flatMap((g) => [g.labels, g.townText]),
    ].join(""),
  );
  // 先頭4バイトに索引長を置き、索引には各領域のバイト数を格納する。
  const index: number[] = [];
  const payload: Uint8Array[] = [];
  function append(bytes: Uint8Array) {
    writeVarint(index, bytes.length);
    payload.push(bytes);
  }
  function appendNames(names: string[]) {
    append(labelLengths(names));
    append(encode(names.join("")));
  }
  append(alphabet);
  appendNames(common);
  writeVarint(index, regions.size);
  for (const [key, { names, codes }] of regions) {
    writeVarint(index, Number(key));
    append(Uint8Array.from(codes));
    appendNames(names);
  }
  writeVarint(index, blocks.size);
  for (const key of blocks.keys()) writeVarint(index, Number(key));
  for (const name of format.POSTAL_COLUMNS) {
    for (const block of groups) {
      const data = block[name];
      append(typeof data === "string" ? encode(data) : data);
    }
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(index.length);
  return Buffer.concat([header, Buffer.from(index), ...payload]);
}

export function packPostalChunks(
  entries: Iterable<Address>,
  lookup: (size: number, code: string) => OfficeRow,
) {
  const master = new Map<string, format.City>();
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
    .slice(0, format.KANA_ESCAPE - 1)
    .map(([c]) => c);
  const symbols = new Map(alphabet.map((c, i) => [c, i + 1]));
  const common = commonTowns(groups);
  const ids = new Map(common.map((row, i) => [townKey(row), i]));
  const kana: Record<string, Uint8Array> = {
    common: encodeReadings(
      common.map((row) => row.townKana),
      symbols,
    ),
    alphabet: Buffer.from(JSON.stringify(alphabet.join("")), "utf16le"),
  };
  const blocks = new Map<string, ReturnType<typeof packGroup>>();
  for (const [prefix, rows] of groups) {
    const block = packGroup(rows, symbols, ids, master);
    kana[`t${prefix}`] = block.townsKana;
    kana[`o${prefix}`] = block.officesKana;
    blocks.set(prefix, block);
  }
  const chunks = packColumns(
    common.map((row) => row.town),
    master,
    blocks,
  );
  const get = createPostalTable(
    createPostalBlocks(() => chunks),
    lookup,
    (key) => kana[key],
  );
  for (const rows of groups.values()) {
    for (const row of rows) deepStrictEqual(get(row.postalCode), row);
  }
  return { chunks, kana };
}
