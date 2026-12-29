import { deepStrictEqual } from "node:assert";
import { deflateSync } from "fflate";
import {
  type City,
  type CityWithKana,
  type PostalChunk,
  parseChunk,
} from "../src/parse-chunk";
import type { Address } from "../src/types";

// 自治体コードが同じでも名称や読みが異なる場合は別の値として残す。
function cityDictionary<T extends string[]>() {
  const values: T[] = [];
  const ids = new Map<string, number>();
  function intern(city: T) {
    const key = JSON.stringify(city);
    const id = ids.get(key);
    if (id !== undefined) return id;
    ids.set(key, values.length);
    return values.push(city) - 1;
  }
  return { values, intern };
}

export function packPostalChunk(prefix: string, rows: Address[]) {
  const cities = cityDictionary<CityWithKana>();
  const officeCities = cityDictionary<City>();
  const deltas: number[] = [],
    oldCodes: string[] = [],
    cityIds: number[] = [];
  const towns: string[] = [],
    townKana: string[] = [],
    flags: number[] = [];
  const officeDeltas: number[] = [],
    officeOldCodes: string[] = [],
    officeCityIds: number[] = [];
  const officeTowns: string[] = [],
    streets: string[] = [],
    names: string[] = [];
  const namesKana: string[] = [],
    postOffices: string[] = [],
    codeTypes: (0 | 1)[] = [];
  let previous = 0,
    previousOffice = 0;
  for (const row of [...rows].sort(
    (a, b) => Number(a.postalCode) - Number(b.postalCode),
  )) {
    const suffix = Number(row.postalCode.slice(3));
    if (row.source === "ken_all") {
      deltas.push(suffix - previous);
      previous = suffix;
      oldCodes.push(row.oldPostalCode);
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
      officeOldCodes.push(row.oldPostalCode);
      officeCityIds.push(
        officeCities.intern([row.jisCode, row.prefecture, row.city]),
      );
      officeTowns.push(row.town);
      streets.push(row.streetAddress);
      names.push(row.companyName);
      namesKana.push(row.companyNameKana);
      postOffices.push(row.postOffice);
      codeTypes.push(row.codeType);
    }
  }
  const columns: PostalChunk = [
    cities.values,
    deltas,
    oldCodes,
    cityIds,
    towns,
    townKana,
    flags,
    officeCities.values,
    officeDeltas,
    officeOldCodes,
    officeCityIds,
    officeTowns,
    streets,
    names,
    namesKana,
    postOffices,
    codeTypes,
  ];
  const bytes = deflateSync(
    new Uint8Array(Buffer.from(JSON.stringify(columns), "utf16le")),
  );
  const decoded = parseChunk(prefix, bytes);
  deepStrictEqual(decoded, new Map(rows.map((row) => [row.postalCode, row])));
  return bytes;
}
