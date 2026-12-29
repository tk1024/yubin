import { inflateSync } from "fflate";
import { normalizeAddressInput } from "../normalize";
import { readVarints } from "../varint";
import type { PostalRule } from "./condition";

const decoder = new TextDecoder("utf-16le");

function signed(value: number) {
  return (value >>> 1) ^ -(value & 1);
}

// 都道府県単位で展開する。全国・補助索引から参照する住所だけを復元する。
export function decodeRules(
  packed: Uint8Array,
  national: (id: number) => string,
  supplement?: (id: number) => string,
) {
  const bytes = inflateSync(packed);
  const start = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.length,
  ).getUint32(0, true);
  const read = readVarints(bytes.subarray(4, start));
  function column() {
    const values = new Uint32Array(read());
    for (let i = 0; i < values.length; i++) values[i] = read();
    return values;
  }
  const sources = column(),
    deltas = column(),
    counts = column();
  const codes = column(),
    attributes = column();
  const [conditions, exceptions]: [string[], string[]] = JSON.parse(
    decoder.decode(bytes.subarray(start)),
  );

  const addresses = [national, supplement, (id: number) => exceptions[id]];
  const ids = [0, 0, 0];
  const result = new Map<string, PostalRule[]>();
  let code = 0,
    row = 0;
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    ids[source] += signed(deltas[i]);
    const address = addresses[source]?.(ids[source]);
    if (address === undefined) throw new Error("Invalid address reference");
    const key = source === 2 ? address : normalizeAddressInput(address);
    const rules: PostalRule[] = [];
    for (let j = 0; j < counts[i]; j++, row++) {
      code += signed(codes[row]);
      const postalCode = String(code).padStart(7, "0");
      const attr = attributes[row];
      const condition = conditions[attr >>> 1];
      rules.push(
        attr & 1 ? [postalCode, condition, 1] : [postalCode, condition],
      );
    }
    result.set(key, rules);
  }
  return result;
}
