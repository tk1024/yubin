import { describe, expect, it } from "vitest";
import { gridAliases, joAlias } from "../hokkaido";

describe("北海道の条の表記", () => {
  it.each([
    ["北一条西", "北1条西"],
    ["西二十五条南", "西25条南"],
    ["発寒十条", "発寒10条"],
    ["北五十条東", "北50条東"],
    ["二十四軒一条", "二十四軒1条"],
    ["十一条", "11条"],
  ])("条の直前だけ数字にする %s", (town, alias) => {
    expect(joAlias(town)).toBe(alias);
  });

  it.each([
    "十文字",
    "六条町",
    "一条通北",
    "北1条西",
    "北一二条西",
    "北百一条",
    "南一十条",
    "南十十条",
  ])("表記を推定しない %s", (town) => expect(joAlias(town)).toBeUndefined());
});

describe("北海道の条と線の範囲", () => {
  it("数字が同じでも単位を残す", () => {
    expect(gridAliases("１条〜３条")).toEqual(["1条", "2条", "3条"]);
    expect(gridAliases("1線〜3線")).toEqual(["1線", "2線", "3線"]);
    expect(gridAliases("１〜１２線")).toHaveLength(12);
    expect(gridAliases("５条")).toEqual(["5条"]);
  });

  it.each([
    "",
    "その他",
    "岐線",
    "3条〜1条",
    "1条〜3線",
    "1条〜3",
    "1〜99999線",
    "0条",
    "０１条",
    "1条、2条",
    "西５〜８線７９〜１１０番地",
  ])("未対応の条件は展開しない %s", (condition) =>
    expect(gridAliases(condition)).toEqual([]));
});
