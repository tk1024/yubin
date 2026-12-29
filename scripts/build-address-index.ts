import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { buildCorpus, corpus, jsonTowns } from "./address-corpus";
import { readTowns } from "./address-data";
import { officeData } from "./office-data";
import { packAddressIndex } from "./pack-address-index";
import { RegionalNames } from "./regional";
import { reverseData } from "./reverse-data";
import { readTownSnapshot } from "./town-snapshot";
import { packChunks, writeDictionary } from "./write-dictionary";

export async function buildAddressIndex(file: string) {
  return packAddressIndex(await corpus(file));
}

export async function buildSuggestIndex(dir: string) {
  return packAddressIndex(await buildCorpus(readTowns(dir)));
}

async function main() {
  const dir = join(__dirname, "../src/__generated__");
  const raw = join(__dirname, "../raw");
  const regional = new RegionalNames();
  const rows = process.argv.includes("--snapshot")
    ? readTownSnapshot()
    : process.argv.includes("--town-only")
      ? readTowns(raw)
      : jsonTowns(join(raw, "addresses.jsonl"));
  const national = await buildCorpus(regional.collect(rows));
  const { chunks, extra } = await reverseData(raw, national, regional);
  if (extra) chunks.supplement = packAddressIndex(extra);
  const bytes = packAddressIndex(national);
  const offices = officeData(raw);
  mkdirSync(dir, { recursive: true });
  writeDictionary(dir, "address", bytes);
  writeDictionary(dir, "reverse", packChunks(chunks));
  writeDictionary(dir, "offices", packChunks(offices));
  console.log(
    "address.bin",
    bytes.length,
    "bytes",
    "supplemental keys",
    extra?.keys.length ?? 0,
  );
}

if (require.main === module) main();
