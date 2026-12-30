import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { JigyosyoAddress, KenAllAddress } from "../src/types";

/** CSVの1行をカンマで分割（ダブルクォート内のカンマを考慮） */
export function parseCsvLine(line: string, location: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (inQuotes) throw new Error(`${location}: Unclosed CSV field`);
  result.push(current);
  return result;
}

function readBit(cols: string[], index: number, location: string): 0 | 1 {
  const value = cols[index];
  if (value === "0") return 0;
  if (value === "1") return 1;
  throw new Error(`${location}:${index + 1}: expected 0 or 1`);
}

export function* readKenAll(dir: string): Generator<KenAllAddress> {
  const lines = readFileSync(join(dir, "utf_ken_all.csv"), "utf8")
    .trimEnd()
    .split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const location = `utf_ken_all.csv:${i + 1}`;
    const cols = parseCsvLine(line, location);
    const postalCode = cols[2];
    if (
      cols.length !== 15 ||
      !/^\d{7}$/.test(postalCode) ||
      !/^\d{5}$/.test(cols[0])
    )
      throw new Error(`${location}: invalid postal record`);
    yield {
      source: "ken_all",
      postalCode,
      oldPostalCode: cols[1],
      jisCode: cols[0],
      prefectureKana: cols[3],
      cityKana: cols[4],
      townKana: cols[5],
      prefecture: cols[6],
      city: cols[7],
      town: cols[8],
      multiPostalCode: readBit(cols, 9, location) === 1,
      koazabanchi: readBit(cols, 10, location) === 1,
      chome: readBit(cols, 11, location) === 1,
      multiTown: readBit(cols, 12, location) === 1,
    };
  }
}

export function* readJigyosyo(dir: string): Generator<JigyosyoAddress> {
  const lines = readFileSync(join(dir, "JIGYOSYO.CSV"), "utf8")
    .trimEnd()
    .split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const location = `JIGYOSYO.CSV:${i + 1}`;
    const cols = parseCsvLine(line, location);
    const postalCode = cols[7];
    if (
      cols.length !== 13 ||
      !/^\d{7}$/.test(postalCode) ||
      !/^\d{5}$/.test(cols[0])
    )
      throw new Error(`${location}: invalid postal record`);
    yield {
      source: "jigyosyo",
      postalCode,
      oldPostalCode: cols[8],
      jisCode: cols[0],
      prefecture: cols[3],
      city: cols[4],
      town: cols[5],
      streetAddress: cols[6],
      companyName: cols[2],
      companyNameKana: cols[1],
      postOffice: cols[9],
      codeType: readBit(cols, 10, location),
    };
  }
}
