import { inflateSync } from "fflate";
import { expect, it, vi } from "vitest";
import type { OfficeRow } from "../../src/address/office-key";
import { createPostalBlocks, createPostalTable } from "../../src/parse-chunk";
import type { Address, JigyosyoAddress, KenAllAddress } from "../../src/types";
import { readVarints } from "../../src/varint";
import { packPostalChunks } from "../pack-postal-chunk";
import { writeVarint } from "../varint";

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

function lookup(_size: number, code: string): OfficeRow {
  return [
    office.companyName,
    office.prefecture,
    office.city + office.town + office.streetAddress,
    code,
  ];
}

it("下5桁のゼロ・旧番号の空白・同じ自治体コードの別表記・事業所の記号を保つ", () => {
  const rows: Address[] = [
    office,
    { ...standard, postalCode: "0019998", cityKana: "別表記" },
    standard,
    { ...office, postalCode: "0010001", codeType: 0 },
  ];
  const bytes = packPostalChunks(rows, lookup);
  expect(bytes).toEqual(packPostalChunks([...rows].reverse(), lookup));
  const decoded = createPostalTable(
    createPostalBlocks((key) => bytes.chunks[key]),
    lookup,
    (key) => bytes.kana[key],
  );
  for (const row of rows) expect(decoded(row.postalCode)).toEqual(row);
});

it("標準の4フラグを全16通りで既存のバイト列に保存し復元する", () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({
    ...standard,
    postalCode: String(10000 + i).padStart(7, "0"),
    multiPostalCode: !!(i & 1),
    koazabanchi: !!(i & 2),
    chome: !!(i & 4),
    multiTown: !!(i & 8),
  }));
  const { chunks, kana } = packPostalChunks(rows, lookup);
  // 事業所のないチャンクでは、文字列領域の直前に1行1バイトのフラグ列がある。
  const data = Buffer.from(inflateSync(chunks["00"]));
  const textStart = data.readUInt32LE(0);
  expect([...data.subarray(textStart - rows.length, textStart)]).toEqual(
    rows.map((_, i) => i),
  );
  const get = createPostalTable(
    createPostalBlocks((k) => chunks[k]),
    lookup,
    (k) => kana[k],
  );
  expect(rows.map((row) => get(row.postalCode))).toEqual(rows);
});

it("事業所だけのチャンクを扱い、不一致の参照は生成時に検出する", () => {
  const { chunks, kana } = packPostalChunks([office], lookup);
  expect(
    createPostalTable(
      createPostalBlocks((k) => chunks[k]),
      lookup,
      (k) => kana[k],
    )(office.postalCode),
  ).toEqual(office);
  expect(() =>
    packPostalChunks([{ ...office, companyName: "別会社" }], lookup),
  ).toThrow();
});

it("同じ上2桁に事業所があっても、該当する番号が引かれるまで参照しない", () => {
  const { chunks, kana } = packPostalChunks([office, standard], lookup);
  const offices = vi.fn(lookup);
  const get = createPostalTable(
    createPostalBlocks((k) => chunks[k]),
    offices,
    (k) => kana[k],
  );
  expect(get("0001111")).toBeNull();
  expect(get("0011111")).toBeNull();
  expect(get(standard.postalCode)).toEqual(standard);
  expect(offices).not.toHaveBeenCalled();
  expect(get(office.postalCode)).toEqual(office);
  expect(get(office.postalCode)).toBe(get(office.postalCode));
  expect(offices).toHaveBeenCalledTimes(1);
});

it("記号表の上限を超えた文字とサロゲートペアを復元する", () => {
  const townKana = `${Array.from({ length: 300 }, (_, i) => String.fromCharCode(0x3000 + i)).join("")}𠮷`;
  const row = { ...standard, townKana, oldPostalCode: "00100" };
  const { chunks, kana } = packPostalChunks([row], lookup);
  expect(
    createPostalTable(
      createPostalBlocks((k) => chunks[k]),
      lookup,
      (k) => kana[k],
    )(row.postalCode),
  ).toEqual(row);
});

it("可変長整数の境界値を保存し、切れた列や桁あふれを検出する", () => {
  const values = [0, 127, 128, 16383, 16384, 0xffffffff];
  const out: number[] = [];
  for (const n of values) writeVarint(out, n);
  const read = readVarints(Uint8Array.from(out));
  expect(values.map(() => read())).toEqual(values);
  expect(read).toThrow();
  expect(readVarints(Uint8Array.of(128))).toThrow();
  expect(readVarints(Uint8Array.of(255, 255, 255, 255, 16))).toThrow();
  expect(() => writeVarint([], 2 ** 32)).toThrow();
});

it.each([
  "通常版",
  "軽量版",
])("%sを先に引いても住所辞書は一度だけ展開する", (first) => {
  const rows = [standard, { ...standard, postalCode: "0200000" }];
  const { chunks, kana } = packPostalChunks(rows, lookup);
  const core = vi.fn((key: string) => chunks[key]);
  const readings = vi.fn((key: string) => kana[key]);
  const blocks = createPostalBlocks(core);
  const lite = createPostalTable(blocks, lookup);
  const full = createPostalTable(blocks, lookup, readings);
  const order = first === "通常版" ? [full, lite] : [lite, full];
  for (const get of order) {
    for (const row of rows) {
      const result = get(row.postalCode);
      expect(result?.town).toBe(row.town);
      if (get === full) expect(result).toEqual(row);
      else expect(result).not.toHaveProperty("townKana");
    }
    if (get === order[0] && get === lite)
      expect(readings).not.toHaveBeenCalled();
  }
  expect(core.mock.calls.flat().sort()).toEqual([
    "00",
    "02",
    "alphabet",
    "c01",
    "common",
  ]);
});

it("同名異読と共通化しない町域を混在させても読みと住所の対応を保つ", () => {
  const rows = [
    standard,
    { ...standard, postalCode: "0010001", town: "別町", townKana: "ベツマチ" },
    { ...standard, postalCode: "0010002", townKana: "キタイチジョー" },
    { ...standard, postalCode: "0200000" },
    { ...standard, postalCode: "0300000", townKana: "キタイチジョー" },
    office,
  ];
  const { chunks, kana } = packPostalChunks(rows, lookup);
  const core = vi.fn((key: string) => chunks[key]);
  const readings = vi.fn((key: string) => kana[key]);
  const blocks = createPostalBlocks(core);
  const lite = createPostalTable(blocks, lookup);
  const get = createPostalTable(blocks, lookup, readings);
  for (const row of rows) {
    expect(get(row.postalCode)).toEqual(row);
    expect(lite(row.postalCode)).toEqual(
      Object.fromEntries(
        Object.entries(row).filter(([key]) => !key.endsWith("Kana")),
      ),
    );
  }
  expect(core).toHaveBeenCalledWith("common");
  expect(readings).toHaveBeenCalledWith("common");
  expect(() =>
    createPostalTable(blocks, lookup, () => undefined)(standard.postalCode),
  ).toThrow("Missing postal data");
});

it("上2桁の境界と下5桁が16ビットに収まらない番号を区別する", () => {
  const rows = [
    "0100000",
    "0134463",
    "0165535",
    "0165536",
    "0199999",
    "0200000",
  ].map((postalCode) => ({ ...standard, postalCode }));
  const { chunks, kana } = packPostalChunks(rows, lookup);
  const get = createPostalTable(
    createPostalBlocks((k) => chunks[k]),
    lookup,
    (k) => kana[k],
  );
  for (const row of rows) expect(get(row.postalCode)).toEqual(row);
  expect(get("0199998")).toBeNull();
});

it("未登録番号では読みを開かず、事業所を先に引いても町域の読みを復元する", () => {
  const rare = {
    ...standard,
    townKana: Array.from({ length: 300 }, (_, i) =>
      String.fromCharCode(0x3000 + i),
    ).join(""),
  };
  const { chunks, kana } = packPostalChunks([rare, office], lookup);
  const readings = vi.fn((key: string) => kana[key]);
  const get = createPostalTable(
    createPostalBlocks((key) => chunks[key]),
    lookup,
    readings,
  );
  expect(get("0019998")).toBeNull();
  expect(readings).not.toHaveBeenCalled();
  expect(get(office.postalCode)).toEqual(office);
  expect(get(rare.postalCode)).toEqual(rare);
  expect(readings.mock.calls).toEqual([["alphabet"], ["00"]]);
});
