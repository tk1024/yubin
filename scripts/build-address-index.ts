import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { frontCoded } from "../src/address/front-coded";
import { buildCorpus, corpus } from "./address-corpus";
import { readTowns } from "./address-data";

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

if (require.main === module) {
  const dir = join(__dirname, "../src/__generated__");
  const raw = join(__dirname, "../raw");
  const index = process.argv.includes("--town-only")
    ? buildSuggestIndex(raw)
    : buildAddressIndex(join(raw, "addresses.jsonl"));
  index.then((bytes) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "address.bin"), bytes);
    writeFileSync(
      join(dir, "suggest.ts"),
      `// Generated file - do not edit\nexport const dictionary: string = "${Buffer.from(bytes).toString("base64")}";\n`,
    );
    console.log("address.bin", bytes.length, "bytes");
  });
}
