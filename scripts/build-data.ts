/**
 * CSV → 圧縮チャンク変換スクリプト
 *
 * raw/utf_ken_all.csv と raw/JIGYOSYO.CSV を読み込み、
 * 郵便番号の上位3桁ごとに列単位でデータを整理、deflate 圧縮し、
 * 索引と連結して src/__generated__/chunks.bin に出力する。
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Address } from "../src/types";
import { packPostalChunk } from "./pack-postal-chunk";
import { readJigyosyo, readKenAll } from "./postal-rows";
import { packChunks, writeDictionary } from "./write-dictionary";

const ROOT = join(__dirname, "..");
const RAW_DIR = join(ROOT, "raw");
const GENERATED_DIR = join(ROOT, "src", "__generated__");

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

  const groups = new Map<string, Address[]>();
  for (const [code, entry] of merged) {
    const prefix = code.slice(0, 3);
    const rows = groups.get(prefix) ?? [];
    rows.push(entry);
    groups.set(prefix, rows);
  }

  const chunks: Record<string, Uint8Array> = {};
  for (const [prefix, rows] of groups) {
    chunks[prefix] = packPostalChunk(prefix, rows);
  }
  const bytes = packChunks(chunks);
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

  console.log("chunks.bin", bytes.length, "bytes", groups.size, "chunks");
}

main();
