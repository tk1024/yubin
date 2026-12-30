/** 日本郵便の CSV と町字データから順引き・逆引き・サジェスト用の辞書をまとめて生成する。 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createOfficeTable } from "../src/address/office-table";
import { createPostalBlocks } from "../src/postal-columns";
import type { Address } from "../src/types";
import { buildAddressData, type TownSource } from "./build-address-index";
import { officeData } from "./office-data";
import { packKana } from "./pack-kana";
import { packPostalChunks } from "./pack-postal-chunk";
import { readJigyosyo, readKenAll } from "./postal-rows";
import { stageDictionaries } from "./stage-dictionaries";
import { writeDictionaries } from "./write-dictionary";

function postalData(raw: string) {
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
  const { lookup } = createOfficeTable(() => offices);
  const { chunks, kana } = packPostalChunks(merged.values(), lookup);
  const readings = packKana(
    kana,
    createPostalBlocks(() => chunks),
    lookup,
  );

  // Stable metadata can be compared even though generated chunks are ignored.
  const sources = ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: createHash("sha256")
      .update(readFileSync(join(raw, file)))
      .digest("hex"),
  }));
  return {
    data: { offices, chunks, kana: readings },
    manifest: { sources, entries: merged.size },
  };
}

export async function buildData(root: string, source: TownSource) {
  const raw = join(root, "raw");
  await stageDictionaries(root, async (dir) => {
    const { data, manifest } = postalData(raw);
    const index = await buildAddressData(raw, source);
    await writeDictionaries(dir, { ...data, ...index });
    return manifest;
  });
}

if (require.main === module) {
  const source = process.argv.includes("--snapshot")
    ? "snapshot"
    : process.argv.includes("--town-only")
      ? "town-only"
      : "json";
  buildData(process.cwd(), source);
}
