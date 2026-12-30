import { join } from "node:path";
import { buildCorpus, corpus, jsonTowns } from "./address-corpus";
import { readTowns } from "./address-data";
import { packAddressIndex } from "./pack-address-index";
import { RegionalNames } from "./regional";
import { reverseData } from "./reverse-data";
import { readTownSnapshot } from "./town-snapshot";
import { packChunks } from "./write-dictionary";

export async function buildAddressIndex(file: string) {
  return packAddressIndex(await corpus(file));
}

export async function buildSuggestIndex(dir: string) {
  return packAddressIndex(await buildCorpus(readTowns(dir)));
}

export type TownSource = "snapshot" | "town-only" | "json";

export async function buildAddressData(raw: string, source: TownSource) {
  const regional = new RegionalNames();
  const rows =
    source === "snapshot"
      ? readTownSnapshot(join(raw, "..", "snapshots"))
      : source === "town-only"
        ? readTowns(raw)
        : jsonTowns(join(raw, "addresses.jsonl"));
  const national = await buildCorpus(regional.collect(rows));
  const { chunks, extra } = await reverseData(raw, national, regional);
  if (extra) chunks.supplement = packAddressIndex(extra);
  return { address: packAddressIndex(national), reverse: packChunks(chunks) };
}

if (require.main === module) {
  throw new Error(
    "Rebuild all dictionaries with pnpm build:data (snapshot) or pnpm build:address-index (local data).",
  );
}
