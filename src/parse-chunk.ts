import { inflateSync } from "fflate";
import type { OfficeRow } from "./address/office-key";
import type { Address } from "./types";
import { readVarints } from "./varint";

export type City = [jis: string, prefecture: string, city: string];
export type CityWithKana = [...City, prefectureKana: string, cityKana: string];
export type OldCode = 0 | 1 | string;
export type PostalText = [
  cities: (string | CityWithKana)[],
  oldCodes: OldCode[],
  towns: string[],
  officeCities: (string | City)[],
  officeOldCodes: OldCode[],
  postOffices: string[],
];

const decoder = new TextDecoder("utf-16le");
function oldCode(code: string, stored: OldCode) {
  if (stored === 0) return `${code.slice(0, 3)}  `;
  return stored === 1 ? code.slice(0, 5) : stored;
}

// 読みは頻出するUTF-16符号単位を1バイトで表す。0は終端、255は原文2バイト。
function readKana(bytes: Uint8Array, alphabet: string) {
  let pos = 0;
  return () => {
    let text = "";
    while (pos < bytes.length) {
      const id = bytes[pos++];
      if (id === 0) return text;
      if (id === 255) {
        if (pos + 2 > bytes.length) break;
        text += String.fromCharCode(bytes[pos++] | (bytes[pos++] << 8));
      } else {
        if (id > alphabet.length) break;
        text += alphabet[id - 1];
      }
    }
    throw new Error("Invalid postal reading");
  };
}

function suffixes(n: number, read: () => number) {
  let suffix = 0;
  const result = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    suffix += read();
    result[i] = suffix;
  }
  return result;
}

function findCode(codes: Uint16Array, suffix: number) {
  let lo = 0,
    hi = codes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (codes[mid] === suffix) return mid;
    if (codes[mid] < suffix) lo = mid + 1;
    else hi = mid;
  }
  return -1;
}

// 一つの上3桁に対し下4桁は一意。標準と事業所を別々の昇順で保存する。
function parseChunk(bytes: Uint8Array, alphabet: string) {
  const data = inflateSync(bytes);
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const kanaStart = header.getUint32(0, true);
  const textStart = header.getUint32(4, true);
  const read = readVarints(data.subarray(8, kanaStart));
  const kana = readKana(data.subarray(kanaStart, textStart), alphabet);
  const [
    cities,
    oldCodes,
    towns,
    officeCities,
    officeOldCodes,
    postOffices,
  ]: PostalText = JSON.parse(decoder.decode(data.subarray(textStart)));
  const n = towns.length,
    m = postOffices.length;
  const standard = {
    codes: suffixes(n, read),
    cityIds: Array.from({ length: n }, read),
    flags: Array.from({ length: n }, read),
    readings: Array.from({ length: n }, kana),
    cities,
    oldCodes,
    towns,
  };
  const offices = {
    codes: suffixes(m, read),
    cityIds: Array.from({ length: m }, read),
    townLengths: Array.from({ length: m }, read),
    nameLengths: Array.from({ length: m }, read),
    codeTypes: Array.from({ length: m }, read),
    readings: Array.from({ length: m }, kana),
    cities: officeCities,
    oldCodes: officeOldCodes,
    postOffices,
  };
  return { standard, offices };
}

export function createPostalTable(
  chunk: (key: string) => Uint8Array | undefined,
  office: (size: number, code: string) => OfficeRow,
) {
  const groups = new Map<string, ReturnType<typeof parseChunk> | null>();
  const cities = new Map<string, Record<string, CityWithKana>>();
  const cache = new Map<string, Address>();
  let alphabet: string | undefined;
  function metadata(key: string) {
    const bytes = chunk(key);
    if (!bytes) throw new Error("Missing postal metadata");
    return JSON.parse(decoder.decode(inflateSync(bytes)));
  }
  function city(jis: string) {
    const key = `c${jis.slice(0, 2)}`;
    let block = cities.get(key);
    if (!block) {
      block = metadata(key) as Record<string, CityWithKana>;
      cities.set(key, block);
    }
    return block[jis];
  }
  return (postalCode: string): Address | null => {
    const cached = cache.get(postalCode);
    if (cached) return cached;
    const prefix = postalCode.slice(0, 3);
    let group = groups.get(prefix);
    if (group === undefined) {
      const bytes = chunk(prefix);
      if (bytes) {
        alphabet ??= metadata("kana") as string;
        group = parseChunk(bytes, alphabet);
      } else group = null;
      groups.set(prefix, group);
    }
    if (!group) return null;
    const suffix = Number(postalCode.slice(3));
    const { standard, offices } = group;
    const i = findCode(standard.codes, suffix);
    let result: Address;
    if (i >= 0) {
      const ref = standard.cities[standard.cityIds[i]];
      const [jisCode, prefecture, cityName, prefectureKana, cityKana] =
        typeof ref === "string" ? city(ref) : ref;
      const flags = standard.flags[i];
      result = {
        source: "ken_all",
        postalCode,
        oldPostalCode: oldCode(postalCode, standard.oldCodes[i]),
        jisCode,
        prefecture,
        prefectureKana,
        city: cityName,
        cityKana,
        town: standard.towns[i],
        townKana: standard.readings[i],
        multiPostalCode: Boolean(flags & 1),
        koazabanchi: Boolean(flags & 2),
        chome: Boolean(flags & 4),
        multiTown: Boolean(flags & 8),
      };
    } else {
      const j = findCode(offices.codes, suffix);
      if (j < 0) return null;
      const ref = offices.cities[offices.cityIds[j]];
      const [jisCode, prefecture, cityName] =
        typeof ref === "string" ? city(ref) : ref;
      const [companyName, , local] = office(offices.nameLengths[j], postalCode);
      const end = cityName.length + offices.townLengths[j];
      result = {
        source: "jigyosyo",
        postalCode,
        oldPostalCode: oldCode(postalCode, offices.oldCodes[j]),
        jisCode,
        prefecture,
        city: cityName,
        town: local.slice(cityName.length, end),
        streetAddress: local.slice(end),
        companyName,
        companyNameKana: offices.readings[j],
        postOffice: offices.postOffices[j],
        codeType: offices.codeTypes[j] === 1 ? 1 : 0,
      };
    }
    cache.set(postalCode, result);
    return result;
  };
}
