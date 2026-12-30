import { deepStrictEqual, strictEqual } from "node:assert";
import { decodeAddressIndex, predictParent } from "../src/address/compact";
import { fields } from "../src/address/suggest-types";
import type { buildCorpus } from "./address-corpus";
import { packSuffixes } from "./pack-suffixes";
import { writeVarint } from "./varint";

// 地名ごとに直前の地名と共通の先頭・末尾を省く。長さは各欄と同じ UTF-16 単位。
function packNames(names: string[]) {
  const frequencies = new Map<number, number>();
  const shapes: number[] = [];
  let previous = "";
  const literals = names.map((name) => {
    const limit = Math.min(name.length, previous.length);
    let front = 0,
      back = 0;
    while (front < limit && previous[front] === name[front]) front++;
    while (
      front + back < limit &&
      previous[previous.length - 1 - back] === name[name.length - 1 - back]
    )
      back++;
    const literal = name.slice(front, name.length - back);
    const shape = (front << 16) | (back << 8) | literal.length;
    frequencies.set(shape, (frequencies.get(shape) ?? 0) + 1);
    shapes.push(shape);
    previous = name;
    return literal;
  });
  // 3種類の長さの頻出する組は1バイト。255は表に収まらない組に使う。
  const table = [...frequencies].sort((a, b) => b[1] - a[1]).slice(0, 255);
  const codes = new Map(table.map(([shape], code) => [shape, code]));
  const sizes = table.map(([shape]) => shape);
  const tags = Uint8Array.from(shapes, (shape) => {
    const code = codes.get(shape);
    if (code !== undefined) return code;
    sizes.push(shape);
    return 255;
  });
  const triples = Uint8Array.from(sizes.flatMap((x) => [x >>> 16, x >>> 8, x]));
  return {
    tags,
    triples,
    tableSize: table.length,
    ...packSuffixes(literals.join("")),
  };
}

export function packAddressIndex({
  keys,
  payload,
  lengths,
}: Awaited<ReturnType<typeof buildCorpus>>): Uint8Array {
  const { addresses, postings } = payload;
  const first = new Map<string, number>();
  const duplicates: number[] = [];
  const known = new Map<string, number>();
  const parents = new Int32Array(addresses.length);
  const levels = new Uint8Array(addresses.length);
  const exceptions: number[] = [];
  const names: string[] = [];
  let units = 0;
  let trim = false;
  addresses.forEach((address, id) => {
    const same = first.get(address);
    if (same === undefined) first.set(address, id);
    else duplicates.push(id, same);
    // 表示が同じでも階層の異なる住所を区別し、実際の親を特定する。
    let path = "",
      pos = 0,
      parent = -1,
      level = 0,
      name = "";
    for (let i = 0; i < fields.length; i++) {
      const length = lengths[id * fields.length + i];
      if (length) {
        if (pos) {
          const found = known.get(path);
          if (found === undefined) throw new Error("Unknown address parent");
          parent = found;
        }
        name = address.slice(pos, pos + length);
        path += "\0".repeat(i - level) + name;
        pos += length;
        level = i;
      }
    }
    known.set(path, id);
    parents[id] = parent;
    levels[id] = level;
    if (parent !== predictParent(id, level, levels, parents)) {
      levels[id] += fields.length;
      exceptions.push(id - parent);
    }
    names.push(name);
    units += name.length;
    if (name.trim() !== name) trim = true;
  });
  const { tags, triples, tableSize, alphabet, suffixes } = packNames(names);
  // 先頭文字ごとのキー数・候補数だけを保存し、検索した区間から候補順を復元する。
  const meta: number[] = [];
  const add = (value: number) => writeVarint(meta, value);
  add(names.length);
  add(units);
  add(alphabet.length);
  add(tableSize);
  add(triples.length);
  add(Number(trim));
  add(duplicates.length / 2);
  duplicates.forEach(add);
  add(exceptions.length);
  exceptions.forEach(add);
  let previous = 0;
  for (let i = 0; i < keys.length; ) {
    const start = i;
    const initial = keys[i].charCodeAt(0) || 0;
    while (i < keys.length && (keys[i].charCodeAt(0) || 0) === initial) i++;
    add(initial - previous);
    add(i - start);
    // 各キーに候補が1件はあるので、同名の候補だけを差分として記録する。
    add(postings[i] - postings[start] - (i - start));
    previous = initial;
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(meta.length);
  const bytes = Buffer.concat([
    header,
    Uint8Array.from(meta),
    levels,
    alphabet,
    triples,
    tags,
    suffixes,
  ]);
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
