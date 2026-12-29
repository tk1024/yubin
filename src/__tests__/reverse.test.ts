import { describe, expect, it } from "vitest";
import { getPostalCode, resolvePostalCode } from "../reverse";
import { reverseCases } from "./fixtures/address-search";

// 地域固有の表記、番地による番号の分岐、事業所の判定は別のテストで扱う。
const standardInputs = [
  "京都市中京区亀屋町",
  "青森市月見野",
  "青森市蛍沢",
  "青森市駒込",
  "山形市十文字",
  "名古屋市天白区塩釜口",
  "島田市牧之原",
  "島田市牧之原254番地",
  "島田市牧之原255番地",
  "島田市牧之原257番地",
  "函館市赤川",
  "函館市赤川町",
  "二戸市浄法寺町下沢",
  "二戸市浄法寺町下ノ沢",
  "花巻市十二丁目",
  "犬上郡多賀町一円",
  "府中市府中町",
  "晴海",
  "中央区晴海",
  "東京都中央区晴海１－２－３",
  "渋谷区存在しない町",
  "",
];

describe("標準郵便番号の逆引き", () => {
  it.each(standardInputs)("「%s」の判定と候補番号を返す", (input) => {
    const expected = reverseCases.find((row) => row.input === input);
    if (!expected) throw new Error(`テストデータがありません: ${input}`);
    const result = resolvePostalCode(input);
    expect(result.status).toBe(expected.status);
    expect([...result.codes].sort()).toEqual([...expected.codes].sort());
    const code = expected.status === "unique" ? expected.codes[0] : null;
    expect(result.postalCode).toBe(code);
    expect(getPostalCode(input)).toBe(code);
  });

  it("丁目の境界を判定し、範囲外の番号を確定しない", () => {
    expect(getPostalCode("札幌市中央区北一条西１９丁目")).toBe("0600001");
    expect(getPostalCode("札幌市中央区北一条西20丁目")).toBe("0640821");
    expect(resolvePostalCode("札幌市中央区北一条西29丁目")).toMatchObject({
      status: "unresolved",
      reason: "condition",
    });
  });

  it("同じ町域で無条件の行と条件付きの行がすべて同じ番号を示す", () => {
    expect(getPostalCode("富山県富山市稲代")).toBe("9392231");
  });

  it("番号の候補と不足情報を区別する", () => {
    expect(resolvePostalCode("晴海")).toMatchObject({
      status: "ambiguous",
      reason: "address",
    });
    const result = resolvePostalCode("青森市駒込");
    expect(result).toMatchObject({ status: "ambiguous", reason: "condition" });
    expect(result.candidates).toContainEqual({
      address: "青森県青森市駒込",
      postalCode: "0300954",
      condition: "月見野",
    });
    expect(resolvePostalCode("島田市牧之原255")).toMatchObject({
      status: "unresolved",
      reason: "condition",
    });
    expect(resolvePostalCode("中央区晴海1-2-3 未知の建物")).toMatchObject({
      status: "unresolved",
      reason: "unparsed",
    });
  });

  it("同名の市を都道府県や町名で絞り込む", () => {
    expect(getPostalCode("東京都府中市府中町")).toBe("1830055");
    expect(getPostalCode("広島県府中市府中町")).toBe("7260005");
    expect(getPostalCode("府中市本町")).toBe("1830027");
  });

  it("サジェストの表示件数を超えて全国の町名を照合する", () => {
    const result = resolvePostalCode("本町");
    expect(result.codes.length).toBeGreaterThan(20);
    expect(result.codes).toEqual(
      expect.arrayContaining(["0400011", "8912123"]),
    );
    expect(new Set(result.codes).size).toBe(result.codes.length);
    expect(result.postalCode).toBeNull();
    expect(getPostalCode("本町")).toBeNull();
  });

  it("空白を除き、先頭のゼロを保持する", () => {
    expect(getPostalCode("　北海道函館市赤川 ")).toBe("0410805");
  });

  it.each([
    "　 ",
    "中央区",
    "中央区晴",
    "東京都渋谷区神宮前存在しない町",
    "東京都中央区晴海オフィスタワーＸ３階",
    "札幌市中央区北1条西2丁目 札幌市役所",
    "金沢市浅野本町ロ104番地 トヨタモビリティ石川株式会社",
  ])("入力途中や未解釈の条件から標準番号を確定しない「%s」", (input) => {
    const result = resolvePostalCode(input);
    expect(result.status).not.toBe("unique");
    expect(result.postalCode).toBeNull();
    expect(getPostalCode(input)).toBeNull();
  });
});
