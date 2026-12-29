import { bound, type Index, ranges } from "../../src/address/front-coded";
export const sorted: Index = {
  encode: (keys) => Buffer.from(JSON.stringify(keys)),
  decode(bytes) {
    const keys: string[] = JSON.parse(new TextDecoder().decode(bytes));
    return ranges((q, upper) => {
      const i = bound(keys, q, upper);
      return [i, keys[i]];
    });
  },
};
