import { deepStrictEqual } from "node:assert";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import { decodeOfficeRows } from "../src/address/office-table";
import { joAlias } from "./hokkaido";
import { packSuffixes } from "./pack-suffixes";
import { readJigyosyo } from "./postal-rows";
import { writeVarint } from "./varint";

function commonPrefix(a: string, b: string) {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
}

// 社名の先頭が市区町村名などと一致すれば、長さと住所内の開始位置を4ビットずつで保存する。
function nameReference(name: string, address: string) {
  let length = 0;
  let offset = 0;
  for (let i = 0; i < Math.min(10, address.length); i++) {
    const n = Math.min(15, commonPrefix(name, address.slice(i)));
    if (n >= 2 && n > length) {
      length = n;
      offset = i;
    }
  }
  return (length << 4) | offset;
}

function packRows(rows: OfficeRow[]) {
  const prefectures: string[] = [];
  const runs: number[] = [];
  const aliases: string[] = [];
  const edits: number[] = [];
  const names: string[] = [];
  const towns: string[] = [];
  const streets: string[] = [];
  const prefixes = new Uint8Array(rows.length);
  const endings = new Uint8Array(rows.length);
  const references = new Uint8Array(rows.length);
  const deltas: number[] = [];
  let previous = 0;

  for (const [i, [name, prefecture, address, code, alias]] of rows.entries()) {
    if (prefecture !== prefectures[prefectures.length - 1]) {
      prefectures.push(prefecture);
      runs.push(0);
    }
    runs[runs.length - 1]++;
    references[i] = nameReference(name, address);
    names.push(name.slice(references[i] >> 4));

    // UTF-16符号単位で共通部分を参照し、残りは最初の全角数字で分ける。
    prefixes[i] = Math.min(255, commonPrefix(address, rows[i - 1]?.[2] ?? ""));
    const rest = address.slice(prefixes[i]);
    const split = /[０-９]/.exec(rest)?.index ?? rest.length;
    towns.push(rest.slice(0, split));
    streets.push(rest.slice(split));

    // 同じ地域の郵便番号は上5桁の差が小さい。下2桁は別の列にまとめる。
    const high = Number(code.slice(0, 5));
    const diff = high - previous;
    writeVarint(deltas, (diff << 1) ^ (diff >> 31));
    previous = high;
    endings[i] = Number(code.slice(5));

    // 「条」の別名は、元の住所から変わる部分だけを保存する。
    if (alias !== undefined) {
      const start = commonPrefix(address, alias);
      let end = address.length;
      let altEnd = alias.length;
      while (
        end > start &&
        altEnd > start &&
        address[end - 1] === alias[altEnd - 1]
      ) {
        end--;
        altEnd--;
      }
      edits.push(i, start, end - start);
      aliases.push(alias.slice(start, altEnd));
    }
  }

  const metadata: number[] = [];
  for (const n of [rows.length, runs.length, aliases.length, ...runs, ...edits])
    writeVarint(metadata, n);
  // CSVは行ごとに解析するため、改行を各値の終端に使える。最終列の欠損も検出する。
  const { alphabet, suffixes } = packSuffixes(
    [...prefectures, ...aliases, ...names, ...towns, ...streets, ""].join("\n"),
  );
  const header = Buffer.alloc(8);
  header.writeUInt32LE(metadata.length + deltas.length, 0);
  header.writeUInt32LE(alphabet.length, 4);
  return Buffer.concat([
    header,
    Uint8Array.from(metadata),
    Uint8Array.from(deltas),
    prefixes,
    endings,
    references,
    alphabet,
    suffixes,
  ]);
}

// 住所の近い行が並ぶCSV順で全列を保存し、逆引きの候補順も保つ。
export function officeData(dir: string): Uint8Array {
  const rows: OfficeRow[] = [];
  for (const {
    companyName,
    prefecture,
    city,
    town,
    streetAddress,
    postalCode,
  } of readJigyosyo(dir)) {
    if (!officeKey(companyName) || !city)
      throw new Error(`Missing office name or municipality: ${postalCode}`);
    const row: OfficeRow = [
      companyName,
      prefecture,
      city + town + streetAddress,
      postalCode,
    ];
    const alias = prefecture === "北海道" ? joAlias(town) : undefined;
    if (alias) row.push(city + alias + streetAddress);
    rows.push(row);
  }
  const bytes = packRows(rows);
  deepStrictEqual(decodeOfficeRows(bytes), rows);
  return bytes;
}
