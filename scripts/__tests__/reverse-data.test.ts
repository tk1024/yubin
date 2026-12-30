import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import type { PostalRule } from "../../src/address/condition";
import { createRuleLookup, decodeRules, ruleId } from "../../src/address/rules";
import { buildCorpus } from "../address-corpus";
import { packRules } from "../pack-rules";
import { reverseData } from "../reverse-data";

it("案内行を除外し、同じ町域の条件と同じ郵便番号の別町域を残す", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yubin-reverse-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const rows = [
    ["0000000", "以下に掲載がない場合"],
    ["0000001", "港町（１〜３丁目）"],
    ["0000002", "港町（その他）"],
    ["0000001", "一円"],
    ["0000003", "浜村一円"],
    ["0000004", "浜村の次に１〜６６３番地がくる場合"],
  ];
  await writeFile(
    join(dir, "utf_ken_all.csv"),
    rows
      .map(
        ([code, town]) =>
          `12345,000,${code},,,,県,浜市南区,${town},0,0,0,0,0,0`,
      )
      .join("\n"),
  );
  const national = await buildCorpus([
    { prefecture: "県", county: "", city: "浜市", ward: "南区", town: "港町" },
  ]);
  const { chunks, extra } = await reverseData(dir, national);
  const decoded = decodeRules(
    chunks.県,
    (id) => national.payload.addresses[id],
    extra ? (id) => extra.payload.addresses[id] : undefined,
  );
  expect(decoded).toStrictEqual(
    new Map([
      [
        "県浜市南区港町",
        [
          ["0000001", "１〜３丁目"],
          ["0000002", "その他"],
        ],
      ],
      ["県浜市南区一円", [["0000001", ""]]],
    ]),
  );
  expect(extra?.keys).toContain("南区一円");
  expect(extra?.keys).not.toContain("港町");
});

it("全国・補助・索引外の表記を混在させても、番号の先頭ゼロ・順序・照合済みフラグを保つ", () => {
  const national = ["県甲市北１条", "県甲市港町", "県甲市山町"];
  const supplement = ["県甲市東町", "県甲市西町"];
  const rules = new Map<string, PostalRule[]>([
    ["県甲市山町", [["9999999", "その他"]]],
    [
      "県甲市西町",
      [
        ["0000001", "１丁目", 1],
        ["9999998", "１丁目"],
      ],
    ],
    ["県甲市別名", [["0000000", "", 1]]],
    [
      "県甲市北1条",
      [
        ["0000001", ""],
        ["0000001", "１丁目"],
      ],
    ],
    ["県甲市東町", [["0000002", "その他"]]],
  ]);
  const chunks = packRules(new Map([["県", rules]]), national, supplement);
  expect(
    decodeRules(
      chunks.県,
      (id) => national[id],
      (id) => supplement[id],
    ),
  ).toStrictEqual(rules);
});

it("全国と補助で同じIDを使えて、表記違いの同じ住所は共通の条件を参照する", () => {
  const national = ["県甲市港町", "県甲市北１条", "県甲市北1条"];
  const supplement = ["県甲市山町", "県甲市北1条"];
  const rules = new Map<string, PostalRule[]>([
    ["県甲市港町", [["9999999", ""]]],
    [
      "県甲市北1条",
      [
        ["0000001", "１丁目", 1],
        ["0000002", "その他"],
      ],
    ],
    ["県甲市山町", [["0000003", ""]]],
  ]);
  const chunks = packRules(new Map([["県", rules]]), national, supplement);
  const lookup = createRuleLookup(chunks.県);
  expect(lookup(ruleId(0, false), national[0])).toEqual([["9999999", ""]]);
  expect(lookup(ruleId(0, true), supplement[0])).toEqual([["0000003", ""]]);
  const shared = rules.get("県甲市北1条");
  expect(lookup(ruleId(1, false), national[1])).toEqual(shared);
  expect(lookup(ruleId(2, false), national[2])).toEqual(shared);
  expect(lookup(ruleId(1, true), supplement[1])).toEqual(shared);
  expect(lookup(ruleId(3, false), "県甲市別町")).toBeUndefined();
});

it("上5桁が履歴から外れた後も、下2桁の増減と重複候補を復元する", () => {
  const candidates: PostalRule[] = [["0000098", "その他"]];
  for (let i = 1; i <= 20; i++) {
    candidates.push([String(i * 100).padStart(7, "0"), ""]);
  }
  candidates.push(
    ["0000099", "１丁目", 1],
    ["0000099", "１丁目", 1],
    ["0000098", "その他"],
    ["0002001", ""],
  );
  const rules = new Map([["県甲市港町", candidates]]);
  const chunks = packRules(new Map([["県", rules]]), ["県甲市港町"], []);
  const lookup = createRuleLookup(chunks.県);
  expect(lookup(ruleId(0, false), "県甲市港町")).toStrictEqual(candidates);
});

it("空の県、候補が空の町域、索引外の町域を区別する", () => {
  const rules = new Map<string, PostalRule[]>([
    ["県甲市港町", []],
    ["県甲市北1条", [["0000000", ""]]],
  ]);
  const chunks = packRules(
    new Map([
      ["空", new Map()],
      ["県", rules],
    ]),
    [],
    [],
  );
  expect(createRuleLookup(chunks.空)(0, "県甲市港町")).toBeUndefined();
  const lookup = createRuleLookup(chunks.県);
  expect(lookup(0, "県甲市港町")).toEqual([]);
  expect(lookup(0, "県甲市北１条")).toEqual([["0000000", ""]]);
  expect(lookup(0, "県甲市山町")).toBeUndefined();
});
