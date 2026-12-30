import { expect, it, vi } from "vitest";
import type { OfficeRow } from "../../src/address/office-key";
import { createKanaReader } from "../../src/kana";
import { createPostalTable } from "../../src/parse-chunk";
import { createPostalBlocks } from "../../src/postal-columns";
import type { Address, JigyosyoAddress, KenAllAddress } from "../../src/types";
import { packKana } from "../pack-kana";
import { packPostalChunks } from "../pack-postal-chunk";

const address: KenAllAddress = {
  source: "ken_all",
  postalCode: "0010001",
  oldPostalCode: "001  ",
  jisCode: "01102",
  prefecture: "北海道",
  prefectureKana: "ホッカイドウ",
  city: "札幌市北区",
  cityKana: "サッポロシキタク",
  town: "北一条",
  townKana: "キタイチジョウ",
  multiPostalCode: false,
  koazabanchi: false,
  chome: false,
  multiTown: false,
};
const office: JigyosyoAddress = {
  source: "jigyosyo",
  postalCode: "0019999",
  oldPostalCode: "001  ",
  jisCode: "01102",
  prefecture: "北海道",
  city: "札幌市北区",
  town: "",
  streetAddress: "一丁目",
  companyName: "株式会社 𠮷田",
  companyNameKana: "ｶﾌﾞｼｷｶﾞｲｼﾔ ﾖｼﾀﾞ",
  postOffice: "札幌北",
  codeType: 1,
};
function lookup(_size: number, code: string): OfficeRow {
  return [
    office.companyName,
    office.prefecture,
    office.city + office.streetAddress,
    code,
  ];
}

function fixture(rows: Address[]) {
  const { chunks, kana } = packPostalChunks(rows, lookup);
  const blocks = createPostalBlocks(() => chunks);
  const data = packKana(kana, blocks, lookup);
  const load = vi.fn(() => data);
  const names = vi.fn(lookup);
  const read = createKanaReader(load, blocks, names);
  const get = createPostalTable(blocks, names, read);
  return { blocks, kana, load, names, read, get };
}

it("通常住所・共通町域の読みは事業所を開かずに復元し、両方の結果を再利用する", () => {
  const other = { ...address, postalCode: "9901000" };
  const { get, read, load, names, kana } = fixture([address, other, office]);
  expect(get("0011111")).toBeNull();
  expect(load).not.toHaveBeenCalled();
  expect(get(address.postalCode)).toEqual(address);
  expect(get(other.postalCode)).toEqual(other);
  expect(read("common")).toEqual(kana.common);
  expect(read("common")?.length).toBeGreaterThan(0);
  const standard = read("t00");
  expect(standard).toEqual(kana.t00);
  expect(names).not.toHaveBeenCalled();
  expect(read("o00")).toEqual(kana.o00);
  expect(read("o00")).toBe(read("o00"));
  expect(read("t00")).toBe(standard);
  expect(names).toHaveBeenCalledTimes(1);
  expect(get(office.postalCode)).toEqual(office);
  expect(load).toHaveBeenCalledTimes(1);
  expect(read("o01")).toBeUndefined();
});

it("事業所だけの地域と空の共通町域を扱う", () => {
  const { get, read } = fixture([office]);
  expect(get(office.postalCode)).toEqual(office);
  expect(read("t00")).toEqual(new Uint8Array());
  expect(read("common")).toEqual(new Uint8Array());
});

it("空の読み・候補数を超える同名異読・エスケープ内の0・長い行を保つ", () => {
  const rare = Array.from({ length: 300 }, (_, i) =>
    String.fromCharCode(0x3000 + i),
  ).join("");
  const readings = [
    "",
    ..."アイウエオカキクケコサシスセソ",
    `${rare}\0\uffff𠮷\ud800`,
    "ツ".repeat(65536),
  ];
  const rows = readings.map((townKana, i) => ({
    ...address,
    postalCode: String(10000 + i).padStart(7, "0"),
    town: "町",
    townKana,
  }));
  const { get, read, kana } = fixture(rows);
  for (const row of rows) expect(get(row.postalCode)).toEqual(row);
  expect(read("t00")).toEqual(kana.t00);
});

it("行の不足や終端のない読みを生成時に検出する", () => {
  const { blocks, kana } = fixture([address]);
  expect(() =>
    packKana({ ...kana, t00: new Uint8Array() }, blocks, lookup),
  ).toThrow(/row count/);
  expect(() =>
    packKana({ ...kana, t00: Uint8Array.of(255, 0, 0) }, blocks, lookup),
  ).toThrow(/reading/);
});

it("共通町域の読みが行単位で欠けた場合も生成時に検出する", () => {
  const { blocks, kana } = fixture([
    address,
    { ...address, postalCode: "1010000" },
  ]);
  expect(kana.common.length).toBeGreaterThan(0);
  expect(() =>
    packKana({ ...kana, common: new Uint8Array() }, blocks, lookup),
  ).toThrow(/row count/);
});
