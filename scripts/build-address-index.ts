import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { frontCoded } from "../src/address/front-coded";
import { buildCorpus, corpus, jsonTowns } from "./address-corpus";
import { readTowns } from "./address-data";
import { officeData } from "./office-data";
import { RegionalNames } from "./regional";
import { reverseData } from "./reverse-data";
import { readTownSnapshot } from "./town-snapshot";
import { packChunks, writeDictionary } from "./write-dictionary";

export async function buildAddressIndex(file: string) {
  return encode(await corpus(file));
}

export async function buildSuggestIndex(dir: string) {
  return encode(await buildCorpus(readTowns(dir)));
}

function encode({
  keys,
  payload,
  lengths,
}: Awaited<ReturnType<typeof corpus>>) {
  // 開始位置を件数に変換してから圧縮する。先頭は検索キー数 + 1。
  const { postings, addresses } = payload;
  for (let i = keys.length; i > 0; i--) postings[i] -= postings[i - 1];
  return zipSync(
    {
      keys: frontCoded.encode(keys),
      postings: new Uint8Array(postings.buffer),
      labels: new TextEncoder().encode(JSON.stringify(addresses)),
      lengths,
    },
    { mtime: new Date(2000, 0, 1) },
  );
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
  if (extra) chunks.supplement = encode(extra);
  const bytes = encode(national);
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
