import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { frontCoded } from "../src/address/front-coded";
import { corpus } from "./address-corpus";

export async function buildAddressIndex(file: string) {
  const { keys, payload, lengths } = await corpus(file);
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
  buildAddressIndex(join(__dirname, "../raw/addresses.jsonl")).then((bytes) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "address.bin"), bytes);
    console.log("address.bin", bytes.length, "bytes");
  });
}
