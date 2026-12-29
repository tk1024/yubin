import { describe, expect, it } from "vitest";
import { getAddress } from "../get-address";
import { reverseCases, suggestCases } from "./fixtures/address-search";

// 逆引き・サジェスト実装前に、期待値の整合性と順引きデータとの対応を確認する。
describe("住所検索のテストデータ", () => {
  it("同じ入力に異なる期待値を登録しない", () => {
    for (const cases of [reverseCases, suggestCases]) {
      expect(new Set(cases.map(({ input }) => input)).size).toBe(cases.length);
    }
  });

  it.each(
    reverseCases,
  )("逆引きの期待番号と町域が対応する: $input", (example) => {
    if (example.status === "notFound") {
      expect(example.codes).toHaveLength(0);
      return;
    }
    const { codes, source, town } = example;
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(code).toMatch(/^\d{7}$/);
      const address = getAddress(code);
      expect(address?.source).toBe(source);
      expect(address?.town.split("（")[0]).toBe(town);
      if (address?.source === "jigyosyo") {
        expect(example.input).toContain(address.companyName.replace(/\s/g, ""));
      }
    }
  });

  it.each(suggestCases)("完全一致と前方一致が重複しない: $input", ({
    input,
    exact,
    prefix,
  }) => {
    const all = [...exact, ...prefix];
    expect(new Set(all).size).toBe(all.length);
    for (const address of exact) {
      expect(address.endsWith(input)).toBe(true);
    }
    for (const address of prefix) {
      expect(address).toContain(input);
      expect(address.endsWith(input)).toBe(false);
    }
  });
});
