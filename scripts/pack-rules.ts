import { deepStrictEqual } from "node:assert";
import { deflateSync } from "fflate";
import type { PostalRule } from "../src/address/condition";
import { decodeRules } from "../src/address/rules";
import { normalizeAddressInput } from "../src/normalize";
import { writeVarint } from "./varint";

// ID と郵便番号の順序は単調でないので、差分の符号を最下位ビットに持たせる。
function zigzag(delta: number) {
  return (delta << 1) ^ (delta >> 31);
}

export function packRules(
  blocks: Map<string, Map<string, PostalRule[]>>,
  national: string[],
  supplement: string[],
) {
  const ids = new Map<string, [source: number, id: number] | null>();
  [national, supplement].forEach((addresses, source) => {
    addresses.forEach((address, id) => {
      const key = normalizeAddressInput(address);
      // 正規化で同じ住所になる複数のIDには例外欄から共通の条件を返す。
      ids.set(key, ids.has(key) ? null : [source, id]);
    });
  });

  const chunks: Record<string, Uint8Array> = {};
  for (const [prefecture, block] of blocks) {
    const sources: number[] = [],
      deltas: number[] = [],
      counts: number[] = [];
    const codes: number[] = [],
      attributes: number[] = [];
    const exceptions: string[] = [];
    const conditions = new Map([["", 0]]);
    const previous = [0, 0, 0];
    let code = 0;
    for (const [address, rules] of block) {
      // 単一の住所IDで表せない場合だけ表記を保存する。
      const [source, id] = ids.get(address) ?? [
        2,
        exceptions.push(address) - 1,
      ];
      sources.push(source);
      deltas.push(zigzag(id - previous[source]));
      previous[source] = id;
      counts.push(rules.length);
      for (const [postalCode, condition, matched] of rules) {
        codes.push(zigzag(Number(postalCode) - code));
        code = Number(postalCode);
        const index = conditions.get(condition) ?? conditions.size;
        conditions.set(condition, index);
        attributes.push((index << 1) | (matched ?? 0));
      }
    }

    const numbers: number[] = [];
    for (const column of [sources, deltas, counts, codes, attributes]) {
      writeVarint(numbers, column.length);
      for (const value of column) writeVarint(numbers, value);
    }
    const strings = Buffer.from(
      JSON.stringify([[...conditions.keys()], exceptions]),
      "utf16le",
    );
    const bytes = new Uint8Array(4 + numbers.length + strings.length);
    new DataView(bytes.buffer).setUint32(0, 4 + numbers.length, true);
    bytes.set(numbers, 4);
    bytes.set(strings, 4 + numbers.length);
    const packed = deflateSync(bytes);
    const restored = decodeRules(
      packed,
      (id) => national[id],
      (id) => supplement[id],
    );
    deepStrictEqual([...restored], [...block]);
    chunks[prefecture] = packed;
  }
  return chunks;
}
