import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAddressSearch } from "../../src/address/search";
import { buildAddressIndex } from "../build-address-index";

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "address-test-"));
  try {
    const file = join(dir, "rows.jsonl");
    const tokyo = { prefecture: "東京都", city: "中央区", town: "晴海" };
    const rows = [
      {
        prefecture: "北海道",
        city: "札幌市",
        ward: "中央区",
        town: "北１条西",
      },
      {
        prefecture: "北海道",
        county: "勇払郡",
        city: "むかわ町",
        town: "晴海",
      },
      { prefecture: "北海道", city: "苫小牧市", town: "晴海町" },
      { ...tokyo, chome: "１丁目" },
      { ...tokyo, chome: "２丁目" },
      { prefecture: "富山県", city: "射水市", town: "晴海台" },
      { prefecture: "広島県", city: "大竹市", town: "晴海" },
    ];
    writeFileSync(
      file,
      [
        ...rows.map((row) => JSON.stringify({ source: "town", ...row })),
        JSON.stringify({ source: "manifest", counts: { town: rows.length } }),
      ].join("\n"),
    );
    const bytes = await buildAddressIndex(file);
    const padded = new Uint8Array(bytes.length + 1);
    padded.set(bytes, 1);
    return createAddressSearch(padded.subarray(1)).suggest;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("住所辞書の生成から検索まで", () => {
  it("丁目をまとめ、完全一致を先に並べ、同順位では登録順を保つ", async () => {
    const search = await setup();
    const { items, hasMore } = search(" 晴海 ");
    expect(items.map((x) => [x.address, x.match])).toEqual([
      ["北海道勇払郡むかわ町晴海", "exact"],
      ["東京都中央区晴海", "exact"],
      ["広島県大竹市晴海", "exact"],
      ["北海道苫小牧市晴海町", "prefix"],
      ["富山県射水市晴海台", "prefix"],
    ]);
    expect(hasMore).toBe(false);
    expect(search("晴海", { limit: 3 })).toEqual({
      items: items.slice(0, 3),
      hasMore: true,
    });
    expect(search("晴海", { offset: 2, limit: 2 })).toEqual({
      items: items.slice(2, 4),
      hasMore: true,
    });
    expect(search("晴海", { offset: 4, limit: 1 })).toEqual({
      items: items.slice(4),
      hasMore: false,
    });
    expect(search("晴海", { offset: 5 })).toEqual({
      items: [],
      hasMore: false,
    });
  });
  it("親の入力中は子を出さず、入力が続いたら次の階層まで絞る", async () => {
    const search = await setup();
    expect(search("中央区").items.map((x) => x.address)).toEqual([
      "北海道札幌市中央区",
      "東京都中央区",
    ]);
    expect(search("中央区", { limit: 1 }).hasMore).toBe(true);
    expect(search("中央区晴").items).toEqual([
      {
        address: "東京都中央区晴海",
        level: "town",
        prefecture: "東京都",
        city: "中央区",
        ward: "",
        county: "",
        town: "晴海",
        match: "prefix",
      },
    ]);
    expect(search("勇払郡").items[0].level).toBe("county");
    expect(search("札幌市中央区").items[0].level).toBe("ward");
    expect(search("北1条西").items[0].address).toBe(
      "北海道札幌市中央区北１条西",
    );
    for (const q of ["　", "海町", "不存在"])
      expect(search(q)).toEqual({ items: [], hasMore: false });
    expect(() => search("晴海", { limit: 0 })).toThrow(RangeError);
    expect(() => search("晴海", { offset: -1 })).toThrow(RangeError);
  });
});
