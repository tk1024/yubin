import { describe, expect, it } from "vitest";
import { matchesNumber } from "../address/condition";

describe("標準郵便番号の数値条件", () => {
  it.each([
    ["１〜１９丁目", "1丁目", true],
    ["１〜１９丁目", "19丁目3番4号", true],
    ["１〜１９丁目", "20丁目", false],
    ["２０〜２８丁目", "20丁目", true],
    ["４３番地", "43番地", true],
    ["４３番地", "42番地", false],
    ["２４８、３３９、７２６番地", "339番地", true],
    ["２４８、３３９、７２６番地", "340番地", false],
  ] as const)("%s と %s を照合する", (condition, number, expected) => {
    expect(matchesNumber(condition, number)).toBe(expected);
  });

  const range =
    "２５０〜３４３番地「２５５、２５６、２５８、２５９、２６２、２７６、２９４〜３００、３０２〜３０４番地を除く」";
  it.each([
    [249, false],
    [250, true],
    [254, true],
    [255, false],
    [256, false],
    [257, true],
    [294, false],
    [299, false],
    [300, false],
    [301, true],
    [303, false],
    [343, true],
    [344, false],
  ] as const)("島田市牧之原の%d番地で除外範囲を反映する", (n, expected) => {
    expect(matchesNumber(range, `${n}番地`)).toBe(expected);
  });

  it.each([
    ["１〜１９丁目", ""],
    ["１〜１９丁目", "2"],
    ["１〜１９丁目", "2-3-4"],
    ["１〜１９丁目", "2番地"],
    ["４３番地", "43番"],
    ["４３番地", "43丁目"],
    ["４３番地", "43番地の2"],
    ["４３番地", "2丁目43番地"],
    ["１丁目「１１を除く」", "1丁目"],
    ["３〜１丁目", "2丁目"],
    ["４００、４００−２番地", "400番地"],
    ["１５番地以上", "16番地"],
    ["３番地「３丁目を除く」", "3番地"],
    ["その他", "3番地"],
    ["１〜１９丁目", "99999999999999999999丁目"],
  ])("%s と %s を安全に比較できないときは未判定にする", (condition, number) => {
    expect(matchesNumber(condition, number)).toBeUndefined();
  });
});
