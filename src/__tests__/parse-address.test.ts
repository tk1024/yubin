import { describe, expect, it } from "vitest";
import { parseAddress } from "../address/parse";
import { suggestCases } from "./fixtures/address-search";

describe("住所解析", () => {
  it("正規化前の文字位置で地名・番地・未解釈部分を切り分ける", () => {
    const input = "　東京都中央区晴海１－２－３ 𠮷野ビル　";
    const result = parseAddress(input);
    expect(result.input).toBe(input);
    expect(result.place).toEqual({
      start: 1,
      end: 9,
      raw: "東京都中央区晴海",
      normalized: "東京都中央区晴海",
    });
    expect(result.number).toEqual({
      start: 9,
      end: 14,
      raw: "１－２－３",
      normalized: "1-2-3",
    });
    expect(result.rest?.raw).toBe("𠮷野ビル");
    for (const span of [result.place, result.number, result.rest]) {
      if (span) expect(input.slice(span.start, span.end)).toBe(span.raw);
    }
    expect(result.candidates.map((c) => c.address)).toEqual([
      "東京都中央区晴海",
    ]);
  });
  it("住所として一致する最長の地名を優先する", () => {
    for (const name of [
      "函館市赤川",
      "函館市赤川町",
      "花巻市十二丁目",
      "札幌市中央区北１条西",
    ]) {
      const parsed = parseAddress(`${name} ２丁目３番４号`);
      expect(parsed.place?.raw).toBe(name);
      expect(parsed.number?.normalized).toBe("2丁目3番4号");
      expect(parsed.rest).toBeNull();
    }
  });
  it("町名の前方一致は除き、同名候補を表示件数で打ち切らない", () => {
    const result = parseAddress("晴海1-2");
    expect(result.candidates.map((c) => c.address).sort()).toEqual(
      [...suggestCases[1].exact].sort(),
    );
    expect(parseAddress("府中市府中町").candidates).toHaveLength(2);
    expect(parseAddress("本町").candidates.length).toBeGreaterThan(20);
    expect(parseAddress("中央区").candidates).toHaveLength(11);
  });
  it.each([
    ["渋谷区", "存在しない町"],
    ["中央区", "晴"],
    ["京都市中京区", "釜座通竹屋町下る亀屋町"],
    ["東京都", "123"],
    ["金沢市浅野本町", "ロ104番地"],
  ])("未対応の文字列を捨てない %s%s", (place, rest) => {
    const parsed = parseAddress(place + rest);
    expect(parsed.place?.raw).toBe(place);
    expect(parsed.number).toBeNull();
    expect(parsed.rest?.raw).toBe(rest);
  });
  it("地名がなければ番地を推定しない", () => {
    expect(parseAddress(" 　")).toEqual({
      input: " 　",
      place: null,
      number: null,
      rest: null,
      candidates: [],
    });
    const parsed = parseAddress("？１－２");
    expect(parsed.place).toBeNull();
    expect(parsed.candidates).toEqual([]);
    expect(parsed.number).toBeNull();
    expect(parsed.rest?.raw).toBe("？１－２");
  });
});
