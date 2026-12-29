import { describe, expect, it } from "vitest";
import { getPostalCode, resolvePostalCode } from "../reverse";

describe("地域別の表記を含む標準郵便番号の逆引き", () => {
  it("日本郵便だけにある京都の通り名も、町名と組み合わせて判定する", () => {
    expect(getPostalCode("京都府京都市上京区東堀川通中立売通下る一町目")).toBe(
      "6028064",
    );
  });

  it.each([
    ["月見野", "0300954", "0300958"],
    ["蛍沢", "0300953", "0300957"],
  ])("大字や字を省略しても駒込の小字「%s」と独立した町域を区別する", (name, child, town) => {
    for (const prefix of ["大字駒込字", "大字駒込", "駒込字", "駒込"]) {
      expect(getPostalCode(`青森市${prefix}${name}`), prefix).toBe(child);
    }
    expect(getPostalCode(`青森市${name}`)).toBe(town);
  });

  it.each([
    ["札幌市中央区北１条西１９丁目", "0600001"],
    ["札幌市中央区北1条西20丁目", "0640821"],
    ["河東郡士幌町士幌西３条", "0801218"],
    ["河東郡士幌町士幌西３線", "0801219"],
  ])("「%s」の数字と単位を照合する", (input, code) => {
    expect(getPostalCode(input)).toBe(code);
  });

  it.each([
    "京都市中京区釜座通竹屋町上る亀屋町",
    "京都市中京区存在しない通亀屋町",
    "札幌市中央区北1条西29丁目",
    "河東郡士幌町士幌西4条",
    "河東郡士幌町士幌西4線",
    "青森市大字駒込字存在しない小字",
    "東京都中央区北1条西2丁目",
    "東京都塩釜市旭町",
    "山形市十文",
    "青森市駒込字その他",
  ])("条件が合わない住所や未対応の宛先から確定しない「%s」", (input) => {
    expect(resolvePostalCode(input).status).not.toBe("unique");
    expect(getPostalCode(input)).toBeNull();
  });
});
