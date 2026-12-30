import { deepStrictEqual, strictEqual } from "node:assert";
import { zipSync } from "fflate";
import { decodeAddressIndex, nextTownIds } from "../src/address/compact";
import { fields } from "../src/address/suggest-types";
import type { buildCorpus } from "./address-corpus";
import { packSuffixes } from "./pack-suffixes";
import { writeVarint } from "./varint";

function packAddresses(addresses: string[]) {
  const prefixes: number[] = [];
  const suffixes = addresses.map((address, i) => {
    const previous = addresses[i - 1] ?? "";
    let n = 0;
    while (n < address.length && address[n] === previous[n]) n++;
    // 共通部分の末尾でサロゲートペアを分断しない。
    if (n && /[\ud800-\udbff]/.test(address[n - 1])) n--;
    writeVarint(prefixes, n);
    return address.slice(n);
  });
  return {
    prefixes: Uint8Array.from(prefixes),
    ...packSuffixes(suffixes.join("")),
  };
}

function zigzag(diff: number) {
  return (diff << 1) ^ (diff >> 31);
}

function packPostings(postings: Uint32Array, lengths: Uint8Array) {
  const start = postings[0];
  const counts: number[] = [];
  writeVarint(counts, start);
  for (let i = 1; i < start; i++)
    writeVarint(counts, postings[i] - postings[i - 1]);
  const parents = Uint8Array.from(
    postings.subarray(start),
    (word) => word & 255,
  );
  const deltas: number[] = [];
  let previous = 0;
  for (let i = 0; i < parents.length; i++) {
    if (parents[i]) continue;
    const id = postings[start + i] >>> 8;
    writeVarint(deltas, zigzag(id - previous));
    previous = id;
  }
  const next = nextTownIds(lengths, postings, parents);
  previous = 0;
  for (let i = 0; i < parents.length; i++) {
    if (!parents[i]) continue;
    const id = postings[start + i] >>> 8;
    writeVarint(deltas, next[previous] === id ? 0 : 1 + zigzag(id - previous));
    previous = id;
  }
  return {
    counts: Uint8Array.from(counts),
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
  // 同じ都道府県・市区町村の文字数が連続するように列ごとにまとめる。
  const columns = new Uint8Array(lengths.length);
  for (let j = 0; j < fields.length; j++) {
    for (let i = 0; i < addresses.length; i++)
      columns[j * addresses.length + i] = lengths[i * fields.length + j];
  }
  // 階層の区切りだけが異なる同一表示住所は、検索時の重複判定に同じIDを使う。
  const first = new Map<string, number>();
  const duplicates: number[] = [];
  addresses.forEach((address, id) => {
    const previous = first.get(address);
    if (previous === undefined) first.set(address, id);
    else {
      writeVarint(duplicates, id);
      writeVarint(duplicates, previous);
    }
  });
  const bytes = zipSync(
    {
      lengths: columns,
      ...(duplicates.length ? { duplicates: Uint8Array.from(duplicates) } : {}),
      ...packAddresses(addresses),
      ...packPostings(postings, lengths),
    },
    { mtime: new Date(2000, 0, 1) },
  );
  // 表示住所から全キーを復元できることを配布前に検証する。
  const decoded = decodeAddressIndex(bytes);
  addresses.forEach((address, id) => {
    strictEqual(decoded.addressAt(id), address);
    strictEqual(decoded.displayId(id), first.get(address));
  });
  deepStrictEqual(decoded.lengths, lengths);
  deepStrictEqual(decoded.postings, postings);
  keys.forEach((key, i) => {
    strictEqual(decoded.keyAt(i), key);
  });
  return bytes;
}
