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

export const PREFIX_WINDOW = 16;

// 上5桁の初出順に、生成時は下2桁、復元時は候補の位置をまとめる。
export function createPrefixGroups() {
  const recent: number[] = [];
  const groups = new Map<number, number[]>();
  function add(value: number, item: number) {
    const prefix =
      value < PREFIX_WINDOW
        ? recent[value]
        : (recent[0] ?? 0) + signed(value - PREFIX_WINDOW);
    if (prefix === undefined || prefix < 0 || prefix > 99999)
      throw new Error("Invalid postal prefix");
    if (value !== 0) {
      if (value < PREFIX_WINDOW) recent.splice(value, 1);
      recent.unshift(prefix);
      if (recent.length > PREFIX_WINDOW) recent.pop();
    }
    const group = groups.get(prefix);
    if (group) group.push(item);
    else groups.set(prefix, [item]);
  }
  return { recent, groups, add };
}

function readCodes(read: () => number, count: number) {
  const positions = createPrefixGroups();
  for (let i = 0; i < count; i++) positions.add(read(), i);
  const codes = new Uint32Array(count);
  for (const [prefix, group] of positions.groups) {
    for (const i of group) {
      const suffix = read();
      if (suffix > 99) throw new Error("Invalid postal suffix");
      codes[i] = prefix * 100 + suffix;
    }
  }
  return codes;
}

function unpackRules(bytes: Uint8Array) {
  const start = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.length,
  ).getUint32(0, true);
  const read = readVarints(bytes.subarray(4, start));
  const [conditions, exceptions]: [string[], string[]] = JSON.parse(
    decoder.decode(bytes.subarray(start)),
  );

  const rows = new Map<number | string, number>();
  for (const supplement of [false, true]) {
    const size = read();
    let id = 0;
    for (let i = 0; i < size; i++) {
      id += read();
      if (id >= 2 ** 24) throw new Error("Invalid address reference");
      rows.set(ruleId(id, supplement), rows.size);
    }
  }
  for (const address of exceptions) rows.set(address, rows.size);

  // i番目の住所の条件は、starts[i]行目からstarts[i + 1]行目の手前まで。
  const starts = new Uint32Array(rows.size + 1);
  for (let i = 0; i < rows.size; i++) {
    const end = starts[i] + read();
    if (end > bytes.length) throw new Error("Invalid rule count");
    starts[i + 1] = end;
  }
  const count = starts[rows.size];
  const codes = readCodes(read, count);
  const attributes = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    attributes[i] = read();
    if (conditions[attributes[i] >>> 1] === undefined)
      throw new Error("Invalid rule condition");
  }
  if (!read.done()) throw new Error("Invalid rule columns");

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
export function createRuleLookup(bytes: Uint8Array) {
  const { rows, rulesAt, hasExceptions } = unpackRules(bytes);
  return (id: number, address: string) => {
    let i = rows.get(id);
    if (i === undefined && hasExceptions)
      i = rows.get(normalizeAddressInput(address));
    return i === undefined ? undefined : rulesAt(i);
  };
}

// 生成時の全件照合用。実行時の逆引きではこのMapを作らない。
export function decodeRules(
  bytes: Uint8Array,
  national: (id: number) => string,
  supplement?: (id: number) => string,
) {
  const { rows, rulesAt } = unpackRules(bytes);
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
