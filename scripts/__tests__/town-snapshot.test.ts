import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { townUrl } from "../download-abr";
import { packTowns, readTownSnapshot } from "../town-snapshot";

const base = {
  prefecture: "京都府",
  county: "",
  city: "京都市",
  ward: "上京区",
  town: "上立売町",
  koaza: "",
  kyotoStreet: "",
};
const street = { ...base, kyotoStreet: "上立売通室町西入下る" };
const kana = {
  ...base,
  prefecture: "石川県",
  city: "金沢市",
  ward: "",
  town: "浅野本町",
  koaza: "ロ",
};
const child = { ...base, koaza: "字十文字" };

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "town-snapshot-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const { bytes, ...metadata } = await packTowns([
    base,
    street,
    base,
    { ...base, koaza: "十文字" },
    kana,
    child,
  ]);
  await writeFile(join(dir, "towns.jsonl.br"), bytes);
  const manifest = join(dir, "towns.json");
  const meta = { ...metadata, url: townUrl };
  await writeFile(manifest, JSON.stringify(meta));
  return { dir, manifest, meta };
}

it("町名までの重複を除き、初出順と逆引きに必要な地域表記を保つ", async () => {
  const { dir, meta } = await fixture();
  const restored = [];
  for await (const row of readTownSnapshot(dir)) restored.push(row);
  expect(restored).toEqual([base, street, kana, child]);
  expect((await packTowns(restored)).sha256).toBe(meta.sha256);
});

it.each([
  { sha256: "bad" },
  { records: 1 },
  { url: "https://example.org/" },
])("記録と一致しない中間データを拒否する %j", async (change) => {
  const { dir, manifest, meta } = await fixture();
  await writeFile(manifest, JSON.stringify({ ...meta, ...change }));
  await expect(readTownSnapshot(dir).next()).rejects.toThrow(/mismatch/);
});

it("空の中間データを作らない", async () => {
  await expect(packTowns([])).rejects.toThrow(/empty/);
});
