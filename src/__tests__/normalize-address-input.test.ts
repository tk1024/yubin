import { describe, expect, it } from "vitest";
import { normalizeAddressInput } from "../normalize";

describe("normalizeAddressInput", () => {
  it.each([
    ["　東京都中央区晴海１－２－３　", "東京都中央区晴海1-2-3"],
    ["\t札幌市中央区北１条西２丁目\n", "札幌市中央区北1条西2丁目"],
    ["金沢市浅野本町ロ１０４番地", "金沢市浅野本町ロ104番地"],
    ["晴海１−２‐３ー４　タワー５０１号室", "晴海1-2-3-4　タワー501号室"],
    [" ０１２３４５６７８９ ", "0123456789"],
    ["　 \t", ""],
    ["", ""],
  ])("表記を整え、再適用しても変化しない: %s", (input, expected) => {
    const result = normalizeAddressInput(input);
    expect(result).toBe(expected);
    expect(normalizeAddressInput(result)).toBe(result);
  });

  it.each([
    "花巻市十二丁目",
    "山形市十文字",
    "千代田区一番町",
    "宝塚市東洋町",
    "二戸市浄法寺町下ノ沢",
    "河東郡士幌町士幌西1線",
    "京都市中京区釜座通竹屋町下る亀屋町",
    "晴海オフィスタワー1階",
    "1丁目2番3号 第三ビル",
    "A－1−B",
    "1〜3丁目",
    "1－",
  ])("固有名詞や数字間以外の記号を保持する: %s", (input) => {
    expect(normalizeAddressInput(input)).toBe(input);
  });
});
