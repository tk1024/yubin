/**
 * CSV → 圧縮チャンク変換スクリプト
 *
 * raw/utf_ken_all.csv と raw/JIGYOSYO.CSV を読み込み、
 * 郵便番号の上位2桁ごとに列単位でデータを整理、deflate 圧縮し、
 * 索引と連結して chunks.bin と kana.bin に出力する。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOfficeTable } from "../src/address/office-table";
import type { Address } from "../src/types";
import { compressChunks, withCompression } from "./compress-data";
import { officeData } from "./office-data";
import { packPostalChunks } from "./pack-postal-chunk";
import { readJigyosyo, readKenAll } from "./postal-rows";
import { packChunks, writeDictionary } from "./write-dictionary";

const ROOT = join(__dirname, "..");
const RAW_DIR = join(ROOT, "raw");
const GENERATED_DIR = join(ROOT, "src", "__generated__");

async function main() {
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

  const offices = officeData(RAW_DIR);
  const table = createOfficeTable((key) => offices[Number(key)]);
  const { chunks, kana } = packPostalChunks(merged.values(), table.lookup);
  const [packedOffices, packedChunks, packedKana] = await withCompression(
    (compress) =>
      Promise.all([
        compressChunks(offices, compress),
        compressChunks(chunks, compress),
        compressChunks(kana, compress),
      ]),
  );
  writeDictionary(GENERATED_DIR, "offices", packChunks(packedOffices));
  writeDictionary(GENERATED_DIR, "kana", packChunks(packedKana));
  const bytes = packChunks(packedChunks);
  writeDictionary(GENERATED_DIR, "chunks", bytes);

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

  console.log(
    "chunks.bin",
    bytes.length,
    "bytes",
    Object.keys(chunks).length,
    "chunks",
  );
}

main();
