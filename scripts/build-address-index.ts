import { join } from "node:path";
import { buildCorpus, corpus, jsonTowns } from "./address-corpus";
import { readTowns } from "./address-data";
import {
  compressChunks,
  smallestDeflate,
  withCompression,
} from "./compress-data";
import { compressIndex } from "./compress-index";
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

export type TownSource = "snapshot" | "town-only" | "json";

export async function writeAddressIndex(
  raw: string,
  dir: string,
  source: TownSource,
) {
  const regional = new RegionalNames();
  const rows =
    source === "snapshot"
      ? readTownSnapshot(join(raw, "..", "snapshots"))
      : source === "town-only"
        ? readTowns(raw)
        : jsonTowns(join(raw, "addresses.jsonl"));
  const national = await buildCorpus(regional.collect(rows));
  const { chunks, extra } = await reverseData(raw, national, regional);
  const [bytes, supplement, packed] = await withCompression((compress) => {
    const encode = smallestDeflate(compress);
    return Promise.all([
      compressIndex(packAddressIndex(national), encode),
      extra ? compressIndex(packAddressIndex(extra), encode) : undefined,
      compressChunks(chunks, compress),
    ]);
  });
  if (supplement) packed.supplement = supplement;
  writeDictionary(dir, "address", bytes);
  writeDictionary(dir, "reverse", packChunks(packed));
  console.log(
    "address.bin",
    bytes.length,
    "bytes",
    "supplemental keys",
    extra?.keys.length ?? 0,
  );
}

if (require.main === module) {
  throw new Error(
    "Rebuild all dictionaries with pnpm build:data (snapshot) or pnpm build:address-index (local data).",
  );
}
