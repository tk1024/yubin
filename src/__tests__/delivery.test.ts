import { describe, expect, it } from "vitest";
import { getPostalCode, resolvePostalCode } from "../reverse";

describe("ビルの階別番号", () => {
  it.each([
    ["仙台市青葉区中央アエル1階", "9806101"],
    ["仙台市青葉区中央アエル ２Ｆ", "9806102"],
    ["仙台市青葉区中央アエル地階", "9806190"],
    ["仙台市青葉区中央アエル（地階・階層不明）", "9806190"],
    ["仙台市青葉区中央アエル階層不明", "9806190"],
    ["東京都中央区晴海オフィスタワーＸ３階", "1046003"],
    ["東京都中央区晴海オフィスタワーX3F", "1046003"],
    ["名古屋市中村区名駅ミッドランドスクエア（高層棟）（１階）", "4506201"],
  ])("%s", (input, expected) => expect(getPostalCode(input)).toBe(expected));
  it.each([
    "",
    "3",
    "3階東",
    "101号室",
    "999階",
    "2階 御中",
  ])("階を確定できないときは推測しない %s", (suffix) => {
    expect(getPostalCode(`仙台市青葉区中央アエル${suffix}`)).toBeNull();
  });
  it("一般の町域の階を事業所やビルとして扱わない", () => {
    expect(getPostalCode("東京都中央区晴海3階")).toBeNull();
  });
});

describe("事業所個別番号", () => {
  const address = "札幌市中央区南二条西２丁目１３番地";
  it("住所を共有する宛先を名称の完全一致で区別する", () => {
    expect(
      getPostalCode(address, {
        companyName: "株式会社 ニッセンレンエスコート",
      }),
    ).toBe("0608508");
    expect(
      getPostalCode(
        `${address}　株式会社ニッセンレンエスコート 道民生活応援ポイント給付事業事務局`,
      ),
    ).toBe("0608411");
    expect(
      resolvePostalCode(address).candidates.every(
        (c) => c.source === "ken_all",
      ),
    ).toBe(true);
  });
  it("宛名も住所も同じ登録が複数ある場合は確定しない", () => {
    const input = "北海道札幌市中央区南三条西１１丁目 札幌市中央区役所";
    const result = resolvePostalCode(input);
    expect(result.status).toBe("ambiguous");
    expect(result.codes.sort()).toEqual(["0608612", "0608766"]);
    expect(result.candidates[0]).toMatchObject({
      companyName: "札幌市中央区役所",
      source: "jigyosyo",
    });
    expect(getPostalCode(input)).toBeNull();
  });
  it("宛名なしなら標準番号、明示された宛名が違うときは保留する", () => {
    const input = "札幌市中央区北1条西2丁目";
    expect(getPostalCode(input)).toBe("0600001");
    expect(getPostalCode(input, { companyName: "札幌市役所" })).toBe("0608611");
    expect(resolvePostalCode(input, { companyName: "別の会社" })).toEqual({
      status: "unresolved",
      reason: "office",
      postalCode: null,
      codes: [],
      candidates: [],
    });
    expect(getPostalCode(input, { companyName: "別の会社" })).toBeNull();
    expect(getPostalCode("札幌市役所")).toBeNull();
    expect(
      getPostalCode("東京都札幌市中央区北1条西2丁目 札幌市役所"),
    ).toBeNull();
  });
});
