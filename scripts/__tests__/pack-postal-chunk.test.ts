import { expect, it, vi } from "vitest";
import type { OfficeRow } from "../../src/address/office-key";
import { createPostalTable } from "../../src/parse-chunk";
import { createPostalBlocks } from "../../src/postal-columns";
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

function readKana(kana: Record<string, Uint8Array>) {
  return (key: string) => kana[key];
}

function openTable(
  { chunks, kana }: ReturnType<typeof packPostalChunks>,
  office = lookup,
) {
  return createPostalTable(
    createPostalBlocks(() => chunks),
    office,
    readKana(kana),
  );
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
  const decoded = openTable(bytes);
  for (const row of rows) expect(decoded(row.postalCode)).toEqual(row);
});

it("標準の4フラグを全16通りで1行1バイトの列に保存し復元する", () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({
    ...standard,
    postalCode: String(10000 + i).padStart(7, "0"),
    multiPostalCode: !!(i & 1),
    koazabanchi: !!(i & 2),
    chome: !!(i & 4),
    multiTown: !!(i & 8),
  }));
  const packed = packPostalChunks(rows, lookup);
  const flags = createPostalBlocks(() => packed.chunks).groupFor("00")?.standard
    .flags;
  expect(flags).toBeInstanceOf(Uint8Array);
  expect(Array.from(flags ?? [])).toEqual(rows.map((_, i) => i));
  const get = openTable(packed);
  expect(rows.map((row) => get(row.postalCode))).toEqual(rows);
});

it("事業所だけのチャンクを扱い、不一致の参照は生成時に検出する", () => {
  const packed = packPostalChunks([office], lookup);
  expect(openTable(packed)(office.postalCode)).toEqual(office);
  expect(() =>
    packPostalChunks([{ ...office, companyName: "別会社" }], lookup),
  ).toThrow();
});

it("同じ上2桁に事業所があっても、該当する番号が引かれるまで参照しない", () => {
  const packed = packPostalChunks([office, standard], lookup);
  const offices = vi.fn(lookup);
  const get = openTable(packed, offices);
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
  const packed = packPostalChunks([row], lookup);
  expect(openTable(packed)(row.postalCode)).toEqual(row);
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
  const core = vi.fn(() => chunks);
  const readings = vi.fn(readKana(kana));
  const blocks = createPostalBlocks(core);
  const lite = createPostalTable(blocks, lookup);
  const full = createPostalTable(blocks, lookup, readings);
  expect(core).not.toHaveBeenCalled();
  const checkFull = () => {
    for (const row of rows) expect(full(row.postalCode)).toEqual(row);
  };
  const checkLite = () => {
    for (const row of rows) {
      const result = lite(row.postalCode);
      expect(result?.town).toBe(row.town);
      expect(result).not.toHaveProperty("townKana");
    }
  };
  if (first === "通常版") {
    checkFull();
    checkLite();
  } else {
    checkLite();
    expect(readings).not.toHaveBeenCalled();
    checkFull();
  }
  expect(core).toHaveBeenCalledTimes(1);
  expect(readings.mock.calls).toEqual([
    ["alphabet"],
    ["t00"],
    ["common"],
    ["t02"],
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
  const core = vi.fn(() => chunks);
  const readings = vi.fn(readKana(kana));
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
  expect(core).toHaveBeenCalledTimes(1);
  expect(blocks.groupFor("00")?.standard.towns).toEqual([0, "別町", 1]);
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
  const get = openTable(packPostalChunks(rows, lookup));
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
  const readings = vi.fn(readKana(kana));
  const get = createPostalTable(
    createPostalBlocks(() => chunks),
    lookup,
    readings,
  );
  expect(get("0019998")).toBeNull();
  expect(readings).not.toHaveBeenCalled();
  expect(get(office.postalCode)).toEqual(office);
  expect(get(rare.postalCode)).toEqual(rare);
  expect(readings.mock.calls).toEqual([["alphabet"], ["o00"], ["t00"]]);
});

it("空の辞書では標準と事業所のどちらも参照しない", () => {
  const offices = vi.fn(lookup);
  const { chunks } = packPostalChunks([], offices);
  const readings = vi.fn();
  const get = createPostalTable(
    createPostalBlocks(() => chunks),
    offices,
    readings,
  );
  expect(get("0000000")).toBeNull();
  expect(offices).not.toHaveBeenCalled();
  expect(readings).not.toHaveBeenCalled();
});

it("前の町域の先頭・末尾を長く共有する町名や空文字を復元する", () => {
  const prefix = "上".repeat(140),
    suffix = "東".repeat(150);
  const rows = [
    "",
    `${prefix}𠮷${suffix}`,
    `${prefix}𠮶${suffix}`,
    `${prefix}${"北".repeat(160)}${suffix}`,
    `${prefix}${"北".repeat(160)}${suffix}`,
    "東",
    "",
  ].map((town, i) => ({
    ...standard,
    postalCode: `123000${i}`,
    town,
    oldPostalCode: i % 2 === 0 ? "000" : "001  ",
  }));
  const { chunks, kana } = packPostalChunks(rows, lookup);
  const padded = Buffer.concat([Buffer.alloc(1), chunks]);
  const get = openTable({ chunks: padded.subarray(1), kana });
  for (const row of rows) expect(get(row.postalCode)).toEqual(row);
});

it("自治体ID・事業所名・町域長・郵便局名が1バイトを超えても他の地域と混ざらない", () => {
  const custom = {
    ...office,
    companyName: "社".repeat(260),
    town: "町".repeat(280),
    postOffice: "局".repeat(290),
  };
  const rows: Address[] = Array.from({ length: 260 }, (_, i) => ({
    ...standard,
    postalCode: String(10000 + i).padStart(7, "0"),
    city: `${standard.city}${i}`,
    cityKana: `${standard.cityKana}${i}`,
  }));
  rows.push(custom, { ...standard, postalCode: "0200001" });
  const lookupLong = (length: number, code: string): OfficeRow => {
    expect(length).toBe(260);
    return [
      custom.companyName,
      custom.prefecture,
      custom.city + custom.town + custom.streetAddress,
      code,
    ];
  };
  const get = openTable(packPostalChunks(rows, lookupLong), lookupLong);
  for (const row of rows.reverse()) expect(get(row.postalCode)).toEqual(row);
});

it("切れた索引、列の欠損、余分なデータを検出する", () => {
  const { chunks } = packPostalChunks([standard], lookup);
  for (const bytes of [
    chunks.subarray(0, 3),
    chunks.subarray(0, 5),
    chunks.subarray(0, -1),
    Buffer.concat([chunks, Buffer.alloc(1)]),
  ]) {
    expect(() => createPostalBlocks(() => bytes).groupFor("00")).toThrow(
      "Invalid postal data",
    );
  }
});

it("壊れた町名の列は対象地域を開く時に検出し、先に開いた地域は再利用する", () => {
  const { chunks } = packPostalChunks(
    [standard, { ...standard, postalCode: "0100001", town: "別町" }],
    lookup,
  );
  // 最終列は町域の差分文字。存在しない2バイトの文字IDにする。
  chunks[chunks.length - 1] = 255;
  const blocks = createPostalBlocks(() => chunks);
  const first = blocks.groupFor("00");
  expect(first?.standard.towns).toEqual([standard.town]);
  expect(() => blocks.groupFor("01")).toThrow("Truncated suffix ID");
  expect(blocks.groupFor("00")).toBe(first);
});

it("JISの先頭ゼロ・上下限と同じ都道府県コードの別表記を保持する", () => {
  const rows = ["00999", "99999", "00000"].map((jisCode, i) => ({
    ...standard,
    postalCode: `555000${i}`,
    jisCode,
    prefecture: `別表記${i}`,
    oldPostalCode: " 001 ",
  }));
  const get = openTable(packPostalChunks(rows, lookup));
  for (const row of rows) expect(get(row.postalCode)).toEqual(row);
});

it("定義外のフラグと重複した郵便番号を検出する", () => {
  const { chunks } = packPostalChunks([standard], lookup);
  const flags = createPostalBlocks(() => chunks).groupFor("00")?.standard.flags;
  if (!flags) throw new Error("Missing flags");
  flags[0] = 16;
  expect(() => createPostalBlocks(() => chunks).groupFor("00")).toThrow(
    "Invalid postal data",
  );
  expect(() => packPostalChunks([standard, standard], lookup)).toThrow(
    "Invalid postal data",
  );
});

it("読みの記号表と切れた読みを検出する", () => {
  const { chunks, kana } = packPostalChunks([standard], lookup);
  const get = (overrides: Record<string, Uint8Array>) =>
    openTable({ chunks, kana: { ...kana, ...overrides } })(standard.postalCode);
  expect(() => get({ alphabet: Buffer.from("[]", "utf16le") })).toThrow(
    "Invalid postal alphabet",
  );
  expect(() => get({ t00: Uint8Array.of(255, 0) })).toThrow(
    "Invalid postal reading",
  );
});
