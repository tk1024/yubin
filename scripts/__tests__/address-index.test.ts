import { describe, expect, it } from "vitest";
import { frontCoded } from "../../src/address/front-coded";
import { doubleArray } from "../benchmark/double-array";
import { sorted } from "../benchmark/sorted";
import { trie } from "../benchmark/trie";

const keys = [
  "A",
  "中央区",
  "中央区晴海",
  "晴海",
  "晴海台",
  "晴海町",
  "𠮷野",
  "𠮷野町",
  "塚",
  ...Array.from({ length: 80 }, (_, i) => `中央区${i}`),
].sort();
describe.each(
  Object.entries({ sorted, frontCoded, trie, doubleArray }),
)("%s", (_, index) => {
  it("辞書を復元し、完全一致と前方一致の範囲を返す", () => {
    const search = index.decode(index.encode(keys));
    for (const q of [
      ...keys,
      "@",
      "中",
      "中央区1",
      "晴",
      "晴海台町",
      "𠮷",
      "不存在",
      "あ",
      "龍",
    ]) {
      const matches = keys.filter((k) => k.startsWith(q));
      const first = matches.length ? keys.indexOf(matches[0]) : 0;
      expect(search(q), q).toEqual([
        first,
        first + matches.length,
        matches[0] === q,
      ]);
    }
  });
});
