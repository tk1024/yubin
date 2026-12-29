/**
 * CSV → 圧縮チャンク変換スクリプト
 *
 * raw/utf_ken_all.csv と raw/JIGYOSYO.CSV を読み込み、
 * 郵便番号の上位3桁ごとに CSV を作成、deflate 圧縮し、
 * base64 エンコードして src/__generated__/chunks.ts に出力する。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "fflate";
import type { Address } from "../src/types";
import { readJigyosyo, readKenAll } from "./postal-rows";

const ROOT = join(__dirname, "..");
const RAW_DIR = join(ROOT, "raw");
const GENERATED_DIR = join(ROOT, "src", "__generated__");

/** Address を CSV 行に変換 */
function toCsvRow(entry: Address): string {
  if (entry.source === "ken_all") {
    return [
      "k",
      entry.postalCode,
      entry.oldPostalCode,
      entry.jisCode,
      entry.prefecture,
      entry.prefectureKana,
      entry.city,
      entry.cityKana,
      entry.town,
      entry.townKana,
      entry.multiPostalCode ? 1 : 0,
      entry.koazabanchi ? 1 : 0,
      entry.chome ? 1 : 0,
      entry.multiTown ? 1 : 0,
    ].join(",");
  }
  return [
    "j",
    entry.postalCode,
    entry.oldPostalCode,
    entry.jisCode,
    entry.prefecture,
    entry.city,
    entry.town,
    entry.streetAddress,
    entry.companyName,
    entry.companyNameKana,
    entry.postOffice,
    entry.codeType,
  ].join(",");
}

function main() {
  mkdirSync(GENERATED_DIR, { recursive: true });

  // 順引きでは標準の先頭行を採用し、事業所の番号を優先する。
  const merged = new Map<string, Address>();
  for (const entry of readKenAll(RAW_DIR)) {
    if (!merged.has(entry.postalCode)) merged.set(entry.postalCode, entry);
  }
  for (const entry of readJigyosyo(RAW_DIR)) {
    merged.set(entry.postalCode, entry);
  }
  console.log(`Total merged entries: ${merged.size}`);

  // 上位3桁でグルーピング → CSV → deflate → base64
  const csvChunks = new Map<string, string[]>();
  for (const [code, entry] of merged) {
    const prefix = code.slice(0, 3);
    let rows = csvChunks.get(prefix);
    if (!rows) {
      rows = [];
      csvChunks.set(prefix, rows);
    }
    rows.push(toCsvRow(entry));
  }

  const entries: string[] = [];
  let totalCsvBytes = 0;
  let totalCompressedBytes = 0;

  for (const [prefix, rows] of csvChunks) {
    const csv = rows.join("\n");
    const csvBytes = new TextEncoder().encode(csv);
    const compressed = deflateSync(csvBytes);
    const base64 = Buffer.from(compressed).toString("base64");

    totalCsvBytes += csvBytes.length;
    totalCompressedBytes += compressed.length;
    entries.push(`"${prefix}":"${base64}"`);
  }

  // src/__generated__/chunks.ts を生成
  const tsContent = `// Generated file - do not edit\nexport const chunks: Record<string, string> = {${entries.join(",")}};\n`;
  writeFileSync(join(GENERATED_DIR, "chunks.ts"), tsContent);

  // Stable metadata can be compared even though generated chunks are ignored.
  const sources = ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: createHash("sha256")
      .update(readFileSync(join(RAW_DIR, file)))
      .digest("hex"),
  }));
  writeFileSync(
    join(ROOT, "postal-data.json"),
    `${JSON.stringify({ sources, entries: merged.size }, null, 2)}\n`,
  );

  console.log(`CSV total: ${(totalCsvBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(
    `Deflated total: ${(totalCompressedBytes / 1024 / 1024).toFixed(2)} MB`,
  );
  console.log(
    `chunks.ts: ${(Buffer.byteLength(tsContent) / 1024 / 1024).toFixed(2)} MB`,
  );
  console.log(`Chunks: ${csvChunks.size}`);
}

main();
