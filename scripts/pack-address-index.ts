import { deepStrictEqual, strictEqual } from "node:assert";
import { zipSync } from "fflate";
import { decodeAddressIndex } from "../src/address/compact";
import type { buildCorpus } from "./address-corpus";

function packAddresses(addresses: string[]) {
  const prefixes = new Uint16Array(addresses.length);
  const suffixes = addresses.map((address, i) => {
    const previous = addresses[i - 1] ?? "";
    let n = 0;
    while (n < address.length && address[n] === previous[n]) n++;
    // UTF-8変換時にサロゲートペアを分断しない。
    if (n && /[\ud800-\udbff]/.test(address[n - 1])) n--;
    prefixes[i] = n;
    return address.slice(n);
  });
  return {
    prefixes: new Uint8Array(prefixes.buffer),
    suffixes: new TextEncoder().encode(suffixes.join("")),
  };
}

function packPostings(postings: Uint32Array) {
  // 先頭はキー数 + 1。以降の開始位置は候補件数に変換する。
  const counts = postings.slice(0, postings[0]);
  for (let i = counts.length - 1; i > 0; i--) counts[i] -= counts[i - 1];
  const parents = new Uint8Array(postings.length - counts.length);
  const deltas: number[] = [];
  let previous = 0;
  for (let i = 0; i < parents.length; i++) {
    const word = postings[counts.length + i];
    parents[i] = word & 255;
    const id = word >>> 8;
    // 住所IDは24ビット。負の差分も小さく保存できるよう ZigZag + varint を使う。
    const diff = id - previous;
    let value = (diff << 1) ^ (diff >> 31);
    while (value >= 128) {
      deltas.push((value & 127) | 128);
      value >>>= 7;
    }
    deltas.push(value);
    previous = id;
  }
  return {
    counts: new Uint8Array(counts.buffer),
    parents,
    deltas: Uint8Array.from(deltas),
  };
}

export function packAddressIndex({
  keys,
  payload,
  lengths,
}: Awaited<ReturnType<typeof buildCorpus>>) {
  const { addresses, postings } = payload;
  const bytes = zipSync(
    { lengths, ...packAddresses(addresses), ...packPostings(postings) },
    { mtime: new Date(2000, 0, 1) },
  );
  // 表示住所から全キーを復元できることを配布前に検証する。
  const decoded = decodeAddressIndex(bytes);
  deepStrictEqual(decoded.addresses, addresses);
  deepStrictEqual(decoded.lengths, lengths);
  deepStrictEqual(decoded.postings, postings);
  keys.forEach((key, i) => {
    strictEqual(decoded.keyAt(i), key);
  });
  return bytes;
}
