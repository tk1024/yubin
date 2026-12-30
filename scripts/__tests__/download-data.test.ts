import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { expect, it, onTestFinished, vi } from "vitest";
import { downloadPostal } from "../download-data";
import { readJigyosyo, readKenAll } from "../postal-rows";

const standard = "utf_ken_all.csv";
const office = "JIGYOSYO.CSV";
const town = '01101,"060  ","0600000",,,,,,"A,""B""",0,0,0,0,0,0';
const company = '01101,,"C,""D""",,,,,0608611,060,,0,0,0';

async function testDir() {
  const dir = await mkdtemp(join(tmpdir(), "postal-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function archive(file: string, row: string, count: number) {
  const data = strToU8(`${row}\r\n`.repeat(count));
  return new Response(new Uint8Array(zipSync({ [file]: data })));
}

it("取得後の両CSVをそのまま読み込める", async () => {
  const dir = await testDir();
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(standard, town, 100_000))
    .mockResolvedValueOnce(archive(office, company, 10_000));
  await downloadPostal(dir, fetchZip);
  expect(readKenAll(dir).next().value).toMatchObject({
    town: 'A,"B"',
    postalCode: "0600000",
  });
  expect(readJigyosyo(dir).next().value).toMatchObject({
    companyName: 'C,"D"',
    postalCode: "0608611",
  });
});

it.each([
  [town.replace("01101", "123"), /invalid postal record/],
  [town.replace("0600000", "123"), /invalid postal record/],
  [town.slice(0, -2), /invalid postal record/],
  [`${town}\r\n${town}"`, /utf_ken_all\.csv:2: Unclosed CSV field/],
  [town, /few rows/],
] as const)("標準番号の不正なデータを拒否する: %s", async (row, error) => {
  const dir = await testDir();
  await expect(
    downloadPostal(dir, async () => archive(standard, row, 1)),
  ).rejects.toThrow(error);
});

it("事業所の郵便番号が不正なら両方の既存CSVを保持する", async () => {
  const dir = await testDir();
  for (const file of [standard, office])
    await writeFile(join(dir, file), "old");
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(standard, town, 100_000))
    .mockResolvedValueOnce(
      archive(office, company.replace("0608611", "123"), 10_000),
    );
  await expect(downloadPostal(dir, fetchZip)).rejects.toThrow(
    /invalid postal record/,
  );
  for (const file of [standard, office])
    expect(await readFile(join(dir, file), "utf8")).toBe("old");
});
