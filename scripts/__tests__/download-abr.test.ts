import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { expect, it, onTestFinished, vi } from "vitest";
import { linkColumns, townColumns } from "../abr-columns";
import { linkRows, townRows } from "../abr-rows";
import { downloadAbr, townUrl } from "../download-abr";

// テストでは最低件数だけを下げ、ダウンロード・生成ともに実際のCSV検証を通す。
vi.mock(import("../abr-rows"), async (original) => ({
  ...(await original()),
  minimumRows: 2,
}));

const master = "mt_town_all.csv";
const postal = "abr_post_code.csv";
const header = townColumns.join(",");
const town = '011011,0001001,"A,""B""",,,,,,,,0,,1';
const rows = `${town}\n${town.replace("0,,1", "0,2025-01-01,1")}\n`;
const link = "011011,,,,,,,,,,,0600000,";
const linkHeader = linkColumns.join(",");

async function testDir() {
  const dir = await mkdtemp(join(tmpdir(), "abr-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function archive(file: string, csv: string | Uint8Array) {
  const bytes = typeof csv === "string" ? strToU8(csv) : csv;
  return new Response(new Uint8Array(zipSync({ [file]: bytes })));
}

it.each([
  ["HTTP", () => new Response(null, { status: 503 }), /503/],
  ["invalid ZIP", () => new Response("invalid"), /zip/i],
  ["wrong entry", () => archive("other.csv", "csv"), /missing/i],
  ["invalid UTF-8", () => archive(master, new Uint8Array([255])), /utf-8/i],
  ["missing headers", () => archive(master, "lg_code\n011011\n"), /header/i],
  ["too few rows", () => archive(master, `${header}\n${town}`), /few rows/i],
  ["duplicate header", () => archive(master, `${header},lg_code\n`), /header/i],
  ["missing column", () => archive(master, `${header}\n1`), /column count/i],
  [
    "invalid ID",
    () => archive(master, `${header}\n${town.replace("0001001", "1")}`),
    /invalid code/i,
  ],
  [
    "unclosed quote",
    () => archive(master, `${header}\n"1`),
    /mt_town_all\.csv:2: Unclosed CSV field/,
  ],
] as const)("rejects %s", async (_, response, error) => {
  const dir = await testDir();
  await expect(downloadAbr(dir, async () => response())).rejects.toThrow(error);
});

it.each([
  [() => new Response(null, { status: 503 }), /503/],
  [
    () => archive(postal, `${linkHeader}\n${link.replace("0600000", "123")}`),
    /invalid code/,
  ],
] as const)("keeps both existing files if the second CSV fails: %s", async (response, error) => {
  const dir = await testDir();
  for (const file of [master, postal]) {
    await writeFile(join(dir, file), "old");
  }
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(master, `${header}\r\n${rows}`))
    .mockResolvedValue(response());
  await expect(downloadAbr(dir, fetchZip)).rejects.toThrow(error);
  for (const file of [master, postal]) {
    expect(await readFile(join(dir, file), "utf8")).toBe("old");
  }
});

it("saves both CSVs with or without a trailing newline", async () => {
  const dir = await testDir();
  const townData = `\uFEFF${header.replace("lg_code", '"lg_code"')}\r\n${rows}`;
  const linkData = `${linkHeader}\n${link}\n${link.replace("011011,", "011011,0001001")}`;
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(master, townData))
    .mockResolvedValueOnce(archive(postal, linkData));
  const source = await downloadAbr(dir, fetchZip);
  expect(source).toMatchObject({
    lastModified: null,
    csvSha256: createHash("sha256").update(townData).digest("hex"),
  });
  expect(await readFile(join(dir, master), "utf8")).toBe(townData);
  expect(await readFile(join(dir, postal), "utf8")).toBe(linkData);
  const towns = [];
  for await (const { row } of townRows(dir)) towns.push(row.pref);
  expect(towns).toEqual(['A,"B"', 'A,"B"']);
  const ids = [];
  for await (const { row } of linkRows(dir)) ids.push(row.machiaza_id);
  expect(ids).toEqual(["", "0001001"]);
});

it("町字マスターだけを取得し、配布元の更新日時と元ファイルのハッシュを返す", async () => {
  const dir = await testDir();
  const data = `${header}\n${rows}`;
  await writeFile(join(dir, postal), "previous");
  const response = archive(master, data);
  response.headers.set("Last-Modified", "Thu, 24 Dec 2026 15:40:48 GMT");
  const zip = new Uint8Array(await response.clone().arrayBuffer());
  const fetchZip = vi.fn().mockResolvedValueOnce(response);
  const source = await downloadAbr(dir, fetchZip, true);
  expect(source).toEqual({
    url: townUrl,
    lastModified: "2026-12-24T15:40:48.000Z",
    zipSha256: createHash("sha256").update(zip).digest("hex"),
    csvSha256: createHash("sha256").update(data).digest("hex"),
    rows: 2,
  });
  expect(fetchZip).toHaveBeenCalledWith(townUrl, expect.anything());
  expect(fetchZip).toHaveBeenCalledTimes(1);
  expect(await readFile(join(dir, master), "utf8")).toBe(data);
  expect(await readFile(join(dir, postal), "utf8")).toBe("previous");
});
