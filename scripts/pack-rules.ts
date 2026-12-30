import { deepStrictEqual } from "node:assert";
import type { PostalRule } from "../src/address/condition";
import {
  createPrefixGroups,
  decodeRules,
  PREFIX_WINDOW,
} from "../src/address/rules";
import { normalizeAddressInput } from "../src/normalize";
import { writeVarint } from "./varint";

function zigzag(delta: number) {
  return (delta << 1) ^ (delta >> 31);
}

type AddressIds = Map<string, [source: number, id: number] | null>;

function packBlock(block: Map<string, PostalRule[]>, ids: AddressIds) {
  // 全国・補助のそれぞれでIDを昇順にすると、多くの差分が1になる。
  // 単一の住所IDで表せない場合だけ、例外として表記を保存する。
  const groups: [id: number, rules: PostalRule[]][][] = [[], []];
  const exceptions = new Map<string, PostalRule[]>();
  for (const [address, rules] of block) {
    const ref = ids.get(address);
    if (ref) groups[ref[0]].push([ref[1], rules]);
    else exceptions.set(address, rules);
  }
  const numbers: number[] = [];
  const rows: PostalRule[][] = [];
  for (const group of groups) {
    group.sort(([a], [b]) => a - b);
    writeVarint(numbers, group.length);
    let previous = 0;
    for (const [id, rules] of group) {
      writeVarint(numbers, id - previous);
      previous = id;
      rows.push(rules);
    }
  }
  for (const rules of exceptions.values()) rows.push(rules);
  for (const rules of rows) writeVarint(numbers, rules.length);

  const suffixes = createPrefixGroups();
  const { recent } = suffixes;
  const conditions = new Map([["", 0]]);
  const attributes: number[] = [];
  for (const rules of rows) {
    for (const [postalCode, condition, matched] of rules) {
      const code = Number(postalCode);
      const prefix = Math.floor(code / 100);
      // 上5桁は直近の出現位置か直前との差。下2桁は同じ上5桁のものをまとめる。
      const index = recent.indexOf(prefix);
      const value =
        index >= 0 ? index : PREFIX_WINDOW + zigzag(prefix - (recent[0] ?? 0));
      writeVarint(numbers, value);
      suffixes.add(value, code % 100);

      const id = conditions.get(condition) ?? conditions.size;
      conditions.set(condition, id);
      attributes.push((id << 1) | (matched ?? 0));
    }
  }
  for (const group of suffixes.groups.values()) {
    for (const suffix of group) writeVarint(numbers, suffix);
  }
  for (const attr of attributes) writeVarint(numbers, attr);

  const header = Buffer.alloc(4);
  header.writeUInt32LE(4 + numbers.length);
  const strings = JSON.stringify([
    [...conditions.keys()],
    [...exceptions.keys()],
  ]);
  return Buffer.concat([
    header,
    Buffer.from(numbers),
    Buffer.from(strings, "utf16le"),
  ]);
}

export function packRules(
  blocks: Map<string, Map<string, PostalRule[]>>,
  national: string[],
  supplement: string[],
) {
  const ids: AddressIds = new Map();
  [national, supplement].forEach((addresses, source) => {
    addresses.forEach((address, id) => {
      const key = normalizeAddressInput(address);
      // 正規化で同じ住所になる複数のIDには例外欄から共通の条件を返す。
      ids.set(key, ids.has(key) ? null : [source, id]);
    });
  });

  const chunks: Record<string, Uint8Array> = {};
  for (const [prefecture, block] of blocks) {
    const bytes = packBlock(block, ids);
    const restored = decodeRules(
      bytes,
      (id) => national[id],
      (id) => supplement[id],
    );
    // 住所の格納順に依存せず、各住所内では候補の順序と重複も照合する。
    deepStrictEqual(restored, block);
    chunks[prefecture] = bytes;
  }
  return chunks;
}
