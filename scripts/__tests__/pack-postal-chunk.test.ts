import { expect, it } from "vitest";
import { parseChunk } from "../../src/parse-chunk";
import type { Address, JigyosyoAddress, KenAllAddress } from "../../src/types";
import { packPostalChunk } from "../pack-postal-chunk";

const standard: KenAllAddress = {
  source: "ken_all",
  postalCode: "0010000",
  oldPostalCode: "001  ",
  jisCode: "01102",
  prefecture: "北海道",
  city: "札幌市北区",
  town: "北一条",
  prefectureKana: "ホッカイドウ",
  cityKana: "サッポロシキタク",
  townKana: "キタイチジョウ",
  multiPostalCode: false,
  koazabanchi: true,
  chome: false,
  multiTown: true,
};
const office: JigyosyoAddress = {
  source: "jigyosyo",
  postalCode: "0019999",
  oldPostalCode: "001",
  jisCode: "01102",
  prefecture: "北海道",
  city: "札幌市北区",
  town: "",
  streetAddress: "１－２",
  companyName: '𠮷田, "本社"',
  companyNameKana: "ヨシダ",
  postOffice: "札幌北",
  codeType: 1,
};

it("下4桁のゼロ・旧番号の空白・同じ自治体コードの別表記・事業所の記号を保つ", () => {
  const rows: Address[] = [
    office,
    { ...standard, postalCode: "0019998", cityKana: "別表記" },
    standard,
    { ...office, postalCode: "0010001", codeType: 0 },
  ];
  const bytes = packPostalChunk("001", rows);
  expect(bytes).toEqual(packPostalChunk("001", [...rows].reverse()));
  const decoded = parseChunk("001", bytes);
  for (const row of rows) expect(decoded.get(row.postalCode)).toEqual(row);
});

it("標準の4フラグを全組合せで復元する", () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({
    ...standard,
    postalCode: String(10000 + i).padStart(7, "0"),
    multiPostalCode: !!(i & 1),
    koazabanchi: !!(i & 2),
    chome: !!(i & 4),
    multiTown: !!(i & 8),
  }));
  expect([...parseChunk("001", packPostalChunk("001", rows)).values()]).toEqual(
    rows,
  );
});

it("事業所だけのチャンクを扱い、異なる上3桁での生成は拒否する", () => {
  expect(
    parseChunk("001", packPostalChunk("001", [office])).get(office.postalCode),
  ).toEqual(office);
  expect(() => packPostalChunk("002", [office])).toThrow();
});
