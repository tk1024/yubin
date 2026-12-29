import { inflateSync } from "fflate";
import type { Address } from "./types";

// 標準・事業所それぞれで同じ列の値をまとめて圧縮する。市区町村はチャンク内の辞書を参照する。
export type City = [jisCode: string, prefecture: string, city: string];
export type CityWithKana = [...City, prefectureKana: string, cityKana: string];
export type PostalChunk = [
  cities: CityWithKana[],
  deltas: number[],
  oldCodes: string[],
  cityIds: number[],
  towns: string[],
  townKana: string[],
  flags: number[],
  officeCities: City[],
  officeDeltas: number[],
  officeOldCodes: string[],
  officeCityIds: number[],
  officeTowns: string[],
  streets: string[],
  names: string[],
  namesKana: string[],
  postOffices: string[],
  codeTypes: (0 | 1)[],
];

const decoder = new TextDecoder("utf-16le");

export function parseChunk(prefix: string, compressed: Uint8Array) {
  const [
    cities,
    deltas,
    oldCodes,
    cityIds,
    towns,
    townKana,
    flagsByRow,
    officeCities,
    officeDeltas,
    officeOldCodes,
    officeCityIds,
    officeTowns,
    streets,
    names,
    namesKana,
    postOffices,
    codeTypes,
  ]: PostalChunk = JSON.parse(decoder.decode(inflateSync(compressed)));
  const map = new Map<string, Address>();
  let suffix = 0;
  for (const [i, delta] of deltas.entries()) {
    suffix += delta;
    const postalCode = prefix + String(suffix).padStart(4, "0");
    const [jisCode, prefecture, city, prefectureKana, cityKana] =
      cities[cityIds[i]];
    const flags = flagsByRow[i];
    map.set(postalCode, {
      source: "ken_all",
      postalCode,
      oldPostalCode: oldCodes[i],
      jisCode,
      prefecture,
      prefectureKana,
      city,
      cityKana,
      town: towns[i],
      townKana: townKana[i],
      multiPostalCode: Boolean(flags & 1),
      koazabanchi: Boolean(flags & 2),
      chome: Boolean(flags & 4),
      multiTown: Boolean(flags & 8),
    });
  }
  suffix = 0;
  for (const [i, delta] of officeDeltas.entries()) {
    suffix += delta;
    const postalCode = prefix + String(suffix).padStart(4, "0");
    const [jisCode, prefecture, city] = officeCities[officeCityIds[i]];
    map.set(postalCode, {
      source: "jigyosyo",
      postalCode,
      oldPostalCode: officeOldCodes[i],
      jisCode,
      prefecture,
      city,
      town: officeTowns[i],
      streetAddress: streets[i],
      companyName: names[i],
      companyNameKana: namesKana[i],
      postOffice: postOffices[i],
      codeType: codeTypes[i],
    });
  }
  return map;
}
