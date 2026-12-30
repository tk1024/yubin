/** 日本郵便の CSV と町字データから順引き・逆引き・サジェスト用の辞書をまとめて生成する。 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createOfficeTable } from "../src/address/office-table";
import type { Address } from "../src/types";
import { type TownSource, writeAddressIndex } from "./build-address-index";
import { compressChunks, withCompression } from "./compress-data";
import { officeData } from "./office-data";
import { packPostalChunks } from "./pack-postal-chunk";
import { readJigyosyo, readKenAll } from "./postal-rows";
import { stageDictionaries } from "./stage-dictionaries";
import { packChunks, writeDictionary } from "./write-dictionary";

async function writePostalData(raw: string, dir: string) {
  // 順引きでは標準の先頭行を採用し、事業所の番号を優先する。
  const merged = new Map<string, Address>();
  for (const entry of readKenAll(raw)) {
    if (!merged.has(entry.postalCode)) merged.set(entry.postalCode, entry);
  }
  for (const entry of readJigyosyo(raw)) {
    merged.set(entry.postalCode, entry);
  }
  console.log(`Total merged entries: ${merged.size}`);

  const offices = officeData(raw);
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
  writeDictionary(dir, "offices", packChunks(packedOffices));
  writeDictionary(dir, "kana", packChunks(packedKana));
  const bytes = packChunks(packedChunks);
  writeDictionary(dir, "chunks", bytes);

  // Stable metadata can be compared even though generated chunks are ignored.
  const sources = ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: createHash("sha256")
      .update(readFileSync(join(raw, file)))
      .digest("hex"),
  }));
  console.log(
    "chunks.bin",
    bytes.length,
    "bytes",
    Object.keys(chunks).length,
    "chunks",
  );
  return { sources, entries: merged.size };
}

export async function buildData(root: string, source: TownSource) {
  const raw = join(root, "raw");
  await stageDictionaries(root, async (dir) => {
    const manifest = await writePostalData(raw, dir);
    await writeAddressIndex(raw, dir, source);
    return manifest;
  });
}

if (require.main === module) {
  const source = process.argv.includes("--snapshot")
    ? "snapshot"
    : process.argv.includes("--town-only")
      ? "town-only"
      : "json";
  buildData(join(__dirname, ".."), source);
}
