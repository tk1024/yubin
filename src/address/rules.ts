import { inflateSync } from "fflate";
import { normalizeAddressInput } from "../normalize";
import { readVarints } from "../varint";
import type { PostalRule } from "./condition";

const decoder = new TextDecoder("utf-16le");

function signed(value: number) {
  return (value >>> 1) ^ -(value & 1);
}

// 全国・補助索引で重複する住所IDを区別する。住所IDは24ビット以内。
export function ruleId(id: number, supplement: boolean) {
  return id * 2 + Number(supplement);
}

// 展開後も残るrulesAtが展開済みバッファを保持しないよう、readを捕捉せず引数で受ける。
function column(read: () => number) {
  const values = new Uint32Array(read());
  for (let i = 0; i < values.length; i++) values[i] = read();
  return values;
}

function unpackRules(packed: Uint8Array) {
  const bytes = inflateSync(packed);
  const start = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.length,
  ).getUint32(0, true);
  const read = readVarints(bytes.subarray(4, start));
  const sources = column(read),
    deltas = column(read),
    counts = column(read);
  const codes = column(read),
    attributes = column(read);
  const [conditions, exceptions]: [string[], string[]] = JSON.parse(
    decoder.decode(bytes.subarray(start)),
  );

  // i番目の住所の条件は、starts[i]行目からstarts[i + 1]行目の手前まで。
  const rows = new Map<number | string, number>();
  const starts = new Uint32Array(counts.length + 1);
  const ids = [0, 0, 0];
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    ids[source] += signed(deltas[i]);
    const id = ids[source];
    if (
      source > 2 ||
      id < 0 ||
      id >= (source === 2 ? exceptions.length : 2 ** 24)
    )
      throw new Error("Invalid address reference");
    const key = source === 2 ? exceptions[id] : ruleId(id, source === 1);
    rows.set(key, i);
    starts[i + 1] = starts[i] + counts[i];
  }
  // 郵便番号の差分をその場で戻す。
  let code = 0;
  for (let i = 0; i < codes.length; i++) {
    code += signed(codes[i]);
    codes[i] = code;
  }

  function rulesAt(i: number) {
    const rules: PostalRule[] = [];
    for (let j = starts[i]; j < starts[i + 1]; j++) {
      const postalCode = String(codes[j]).padStart(7, "0");
      const attr = attributes[j];
      const condition = conditions[attr >>> 1];
      rules.push(
        attr & 1 ? [postalCode, condition, 1] : [postalCode, condition],
      );
    }
    return rules;
  }
  return { rows, rulesAt, hasExceptions: exceptions.length > 0 };
}

// 住所の復元は検索側で済んでいる。条件の配列は該当する町域についてだけ作る。
export function createRuleLookup(packed: Uint8Array) {
  const { rows, rulesAt, hasExceptions } = unpackRules(packed);
  return (id: number, address: string) => {
    let i = rows.get(id);
    if (i === undefined && hasExceptions)
      i = rows.get(normalizeAddressInput(address));
    return i === undefined ? undefined : rulesAt(i);
  };
}

// 生成時の全件照合用。実行時の逆引きではこのMapを作らない。
export function decodeRules(
  packed: Uint8Array,
  national: (id: number) => string,
  supplement?: (id: number) => string,
) {
  const { rows, rulesAt } = unpackRules(packed);
  const result = new Map<string, PostalRule[]>();
  for (const [key, i] of rows) {
    if (typeof key === "string") result.set(key, rulesAt(i));
    else {
      const address = (key % 2 ? supplement : national)?.(key >>> 1);
      if (address === undefined) throw new Error("Invalid address reference");
      result.set(normalizeAddressInput(address), rulesAt(i));
    }
  }
  return result;
}
