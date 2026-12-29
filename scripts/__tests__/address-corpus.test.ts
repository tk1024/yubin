import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { corpus } from "../address-corpus";

async function build(
  ...rows: {
    source: string;
    counts?: { town: number };
    [key: string]: unknown;
  }[]
) {
  const dir = await mkdtemp(join(tmpdir(), "yubin-corpus-"));
  try {
    const path = join(dir, "addresses.jsonl");
    if (!rows.some((row) => row.source === "manifest"))
      rows.push({
        source: "manifest",
        counts: { town: rows.filter((row) => row.source === "town").length },
      });
    await writeFile(path, rows.map((row) => JSON.stringify(row)).join("\n"));
    return await corpus(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const town = {
  source: "town",
  prefecture: "東京都",
  county: "",
  city: "中央区",
  ward: "",
  town: "晴海",
};

it("丁目をまとめ、空の階層を飛ばして各階層から検索できるキーを作る", async () => {
  const { towns, keys, payload, lengths } = await build(
    { source: "ken_all" },
    { ...town, chome: "１丁目" },
    { ...town, chome: "２丁目" },
  );
  expect(towns).toBe(2);
  expect(payload.addresses).toEqual([
    "東京都",
    "東京都中央区",
    "東京都中央区晴海",
  ]);
  expect([...lengths]).toEqual([3, 0, 0, 0, 0, 3, 0, 3, 0, 0, 3, 0, 3, 0, 2]);
  expect(keys).toEqual(
    [
      "東京都",
      "中央区",
      "東京都中央区",
      "晴海",
      "中央区晴海",
      "東京都中央区晴海",
    ].sort(),
  );
  const key = keys.indexOf("中央区晴海");
  const { postings } = payload;
  expect(postings[postings[key]] >>> 8).toBe(2);
  expect(postings[postings[key]] & 255).toBe(3);
});

it("検索キーは正規化し、住所は原表記のUTF-16長で保持する", async () => {
  const { keys, lengths, payload } = await build({
    ...town,
    prefecture: "北海道",
    city: "札幌市",
    ward: "中央区",
    town: "𠮷野１",
  });
  expect(keys).toContain("中央区𠮷野1");
  expect(payload.addresses[3]).toBe("北海道札幌市中央区𠮷野１");
  expect([...lengths.slice(-5)]).toEqual([3, 0, 3, 3, 4]);
});

it("町字のないファイルを拒否する", async () => {
  await expect(build({ source: "manifest" })).rejects.toThrow(/empty/);
});

it("階層の長さや親の長さが1バイトを超えたら拒否する", async () => {
  await expect(build({ ...town, town: "町".repeat(256) })).rejects.toThrow(
    /overflow/,
  );
  await expect(build({ ...town, city: "市".repeat(254) })).rejects.toThrow(
    /overflow/,
  );
});

it("町字の行数が記録と違うファイルを拒否する", async () => {
  await expect(
    build(town, { source: "manifest", counts: { town: 2 } }),
  ).rejects.toThrow(/manifest/);
});
