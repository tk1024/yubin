import { inflateSync } from "fflate";
import type { OfficeRow } from "./address/office-key";
import { decodeSuffixes } from "./address/suffixes";
import type { Address, LiteAddress } from "./types";
import { readVarints } from "./varint";

export type City = [jis: string, prefecture: string, city: string];
type Reader = (key: string) => Uint8Array | undefined;
type OfficeLookup = (size: number, code: string) => OfficeRow;
export type OldCode = 0 | 1 | string;
export type PostalText = [
  cities: (string | City)[],
  oldCodes: OldCode[],
  towns: (string | number)[],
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
  const result = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    suffix += read();
    result[i] = suffix;
  }
  return result;
}

function findCode(codes: Uint32Array, suffix: number) {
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

// 一つの上2桁に対し下5桁は一意。標準と事業所を別々の昇順で保存する。
function parseChunk(
  bytes: Uint8Array,
  alphabet: Uint8Array,
  kana?: () => string,
) {
  const data = inflateSync(bytes);
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const textStart = header.getUint32(0, true);
  const read = readVarints(data.subarray(4, textStart));
  const [
    cities,
    oldCodes,
    towns,
    officeCities,
    officeOldCodes,
    postOffices,
  ]: PostalText = JSON.parse(
    decodeSuffixes(alphabet, data.subarray(textStart)),
  );
  const n = towns.length,
    m = postOffices.length;
  const standard = {
    codes: suffixes(n, read),
    cityIds: Array.from({ length: n }, read),
    flags: Array.from({ length: n }, read),
    // 読みは自治体ごとに都道府県・市区町村の順、その後に未共通化の町域と事業所が続く。
    cityKana:
      kana && Array.from({ length: cities.length }, () => [kana(), kana()]),
    readings:
      kana && towns.map((town) => (typeof town === "string" ? kana() : town)),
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
    readings: kana && Array.from({ length: m }, kana),
    cities: officeCities,
    oldCodes: officeOldCodes,
    postOffices,
  };
  return { standard, offices };
}

function unpack(reader: Reader, key: string) {
  const bytes = reader(key);
  if (!bytes) throw new Error(`Missing postal data: ${key}`);
  return inflateSync(bytes);
}

function metadata<T>(reader: Reader, key: string): T {
  return JSON.parse(decoder.decode(unpack(reader, key)));
}

export function createPostalTable(
  chunk: Reader,
  office: OfficeLookup,
): (code: string) => LiteAddress | null;
export function createPostalTable(
  chunk: Reader,
  office: OfficeLookup,
  kana: Reader,
): (code: string) => Address | null;
export function createPostalTable(
  chunk: Reader,
  office: OfficeLookup,
  kana?: Reader,
) {
  const groups = new Map<string, ReturnType<typeof parseChunk> | null>();
  const cities = new Map<string, Record<string, City>>();
  const cache = new Map<string, LiteAddress>();
  let textAlphabet: Uint8Array | undefined;
  let alphabet: string | undefined;
  let towns: string[] | undefined;
  let readings: string[] | undefined;
  function kanaReader(reader: Reader, key: string) {
    alphabet ??= metadata<string>(reader, "alphabet");
    return readKana(unpack(reader, key), alphabet);
  }
  function townName(ref: string | number) {
    if (typeof ref === "string") return ref;
    towns ??= metadata<string[]>(chunk, "common");
    return towns[ref];
  }
  function townReading(ref: string | number, reader: Reader) {
    if (typeof ref === "string") return ref;
    towns ??= metadata<string[]>(chunk, "common");
    readings ??= Array.from(
      { length: towns.length },
      kanaReader(reader, "common"),
    );
    return readings[ref];
  }
  function city(jis: string) {
    const key = `c${jis.slice(0, 2)}`;
    let block = cities.get(key);
    if (!block) {
      block = metadata<Record<string, City>>(chunk, key);
      cities.set(key, block);
    }
    return block[jis];
  }
  return (postalCode: string): LiteAddress | null => {
    const cached = cache.get(postalCode);
    if (cached) return cached;
    const prefix = postalCode.slice(0, 2);
    let group = groups.get(prefix);
    if (group === undefined) {
      const bytes = chunk(prefix);
      if (bytes) {
        const read = kana && kanaReader(kana, prefix);
        textAlphabet ??= unpack(chunk, "alphabet");
        group = parseChunk(bytes, textAlphabet, read);
      } else group = null;
      groups.set(prefix, group);
    }
    if (!group) return null;
    const suffix = Number(postalCode.slice(2));
    const { standard, offices } = group;
    const i = findCode(standard.codes, suffix);
    let result: LiteAddress;
    if (i >= 0) {
      const id = standard.cityIds[i];
      const ref = standard.cities[id];
      const [jisCode, prefecture, cityName] =
        typeof ref === "string" ? city(ref) : ref;
      const flags = standard.flags[i];
      result = {
        source: "ken_all",
        postalCode,
        oldPostalCode: oldCode(postalCode, standard.oldCodes[i]),
        jisCode,
        prefecture,
        ...(standard.cityKana && { prefectureKana: standard.cityKana[id][0] }),
        city: cityName,
        ...(standard.cityKana && { cityKana: standard.cityKana[id][1] }),
        town: townName(standard.towns[i]),
        ...(kana &&
          standard.readings && {
            townKana: townReading(standard.readings[i], kana),
          }),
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
        ...(offices.readings && { companyNameKana: offices.readings[j] }),
        postOffice: offices.postOffices[j],
        codeType: offices.codeTypes[j] === 1 ? 1 : 0,
      };
    }
    cache.set(postalCode, result);
    return result;
  };
}
