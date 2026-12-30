import { describe, expect, it } from "vitest";
import { suggest } from "../suggest";
import { suggestCases } from "./fixtures/address-search";

describe("suggest", () => {
  it.each(
    suggestCases,
  )("全国辞書で「$input」の完全一致を前方一致より先に返す", ({
    input,
    exact,
    prefix,
  }) => {
    const { items, hasMore } = suggest(input);
    expect(hasMore).toBe(false);
    expect(items.map((item) => item.match)).toEqual([
      ...exact.map(() => "exact"),
      ...prefix.map(() => "prefix"),
    ]);
    const addresses = items.map((item) => item.address);
    expect(addresses.slice(0, exact.length).sort()).toEqual([...exact].sort());
    expect(addresses.slice(exact.length).sort()).toEqual([...prefix].sort());
  });

  it("住所を階層別に返し、特別区と政令市の区を区別する", () => {
    expect(suggest("中央区晴").items).toEqual([
      {
        address: "東京都中央区晴海",
        level: "town",
        match: "prefix",
        prefecture: "東京都",
        county: "",
        city: "中央区",
        ward: "",
        town: "晴海",
      },
    ]);
    expect(suggest("札幌市中央区").items[0]).toMatchObject({
      level: "ward",
      city: "札幌市",
      ward: "中央区",
      town: "",
    });
  });

  it("前後の空白と全角数字を正規化して検索する", () => {
    const result = suggest("北10条西");
    expect(result.items.length).toBeGreaterThan(0);
    expect(suggest("　北１０条西 ")).toEqual(result);
    expect(suggest("　 ")).toEqual({ items: [], hasMore: false });
  });

  it("既定は20件で、続きがあれば hasMore を返す", () => {
    const page = suggest("大");
    expect(page.items).toHaveLength(20);
    expect(page.hasMore).toBe(true);
  });

  it("広い前方一致の先頭と途中のページが全件の登録順に一致する", () => {
    const { items } = suggest("大", { limit: Number.MAX_SAFE_INTEGER });
    const exactCount = items.filter((item) => item.match === "exact").length;
    for (const offset of [
      0,
      Math.max(0, exactCount - 2),
      exactCount,
      exactCount + 5,
      items.length - 5,
    ]) {
      expect(suggest("大", { offset, limit: 5 })).toEqual({
        items: items.slice(offset, offset + 5),
        hasMore: offset + 5 < items.length,
      });
    }
  });

  it("取得範囲の境界で候補を重複させず、最終ページと範囲外を判別する", () => {
    const { items } = suggest("中央区");
    expect(suggest("中央区", { limit: 1 })).toEqual({
      items: items.slice(0, 1),
      hasMore: true,
    });
    expect(suggest("中央区", { offset: 1, limit: 10 })).toEqual({
      items: items.slice(1),
      hasMore: false,
    });
    expect(suggest("中央区", { offset: items.length })).toEqual({
      items: [],
      hasMore: false,
    });
  });

  it.each([
    { limit: 0 },
    { limit: 1.5 },
    { limit: Infinity },
    { offset: -1 },
    { offset: Number.NaN },
    { offset: Number.MAX_SAFE_INTEGER + 1 },
  ])("不正な取得範囲 %o を拒否する", (options) => {
    expect(() => suggest("晴海", options)).toThrow(RangeError);
  });
});
