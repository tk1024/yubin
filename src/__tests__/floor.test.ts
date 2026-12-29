import { describe, expect, it } from "vitest";
import { floorCondition } from "../address/floor";

describe("ビル名に続く階数", () => {
  it.each([
    ["3階", "3階"],
    ["３Ｆ", "3階"],
    ["３ｆ", "3階"],
    ["12F", "12階"],
    ["　12f ", "12階"],
    ["（３階）", "3階"],
    ["(７０階)", "70階"],
  ])("「%s」を日本郵便の条件に合わせる", (input, expected) => {
    expect(floorCondition(input)).toBe(expected);
  });

  it.each([
    "地階",
    "地下1階",
    "地下２Ｆ",
    "B1F",
    "ｂ２ｆ",
    "（Ｂ１階）",
    "階層不明",
    "（地階・階層不明）",
  ])("「%s」を明示された地階・階層不明として扱う", (input) => {
    expect(floorCondition(input)).toBe("地階・階層不明");
  });

  it.each([
    "",
    "　",
    "不明",
    "階",
    "0階",
    "00Ｆ",
    "B0F",
    "B1",
    "地下",
    "B棟",
    "3",
    "3F建て",
    "3階301号室",
    "301号室",
    "3階 受付",
    "第3階",
    "1-2-3F",
    "-1階",
    "3.5階",
    "（３階",
    "3階)",
    "（3階)",
    "（高層棟）（３階）",
    "地階・階層不明3階",
  ])("「%s」から階数を推測しない", (input) => {
    expect(floorCondition(input)).toBeUndefined();
  });
});
