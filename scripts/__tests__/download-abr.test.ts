import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { expect, it, onTestFinished, vi } from "vitest";
import { linkColumns, townColumns } from "../abr-columns";
import { downloadAbr } from "../download-abr";

const master = "mt_town_all.csv";
const postal = "abr_post_code.csv";
const header = townColumns.join(",");
const rows = "1\n".repeat(500_000);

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
  ["too few rows", () => archive(master, `${header}\n`), /rows/i],
] as const)("rejects %s", async (_, response, error) => {
  const dir = await testDir();
  await expect(downloadAbr(dir, async () => response())).rejects.toThrow(error);
});

it("keeps both existing files if the second download fails", async () => {
  const dir = await testDir();
  for (const file of [master, postal]) {
    await writeFile(join(dir, file), "old");
  }
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(master, `${header}\r\n${rows}`))
    .mockResolvedValue(new Response(null, { status: 503 }));
  await expect(downloadAbr(dir, fetchZip)).rejects.toThrow(/503/);
  for (const file of [master, postal]) {
    expect(await readFile(join(dir, file), "utf8")).toBe("old");
  }
});

it("saves both CSVs with or without a trailing newline", async () => {
  const dir = await testDir();
  const townData = `${header}\r\n${rows}`;
  const linkData = `${linkColumns.join(",")}\n${rows.trimEnd()}`;
  const fetchZip = vi
    .fn()
    .mockResolvedValueOnce(archive(master, townData))
    .mockResolvedValueOnce(archive(postal, linkData));
  await downloadAbr(dir, fetchZip);
  expect(await readFile(join(dir, master), "utf8")).toBe(townData);
  expect(await readFile(join(dir, postal), "utf8")).toBe(linkData);
});

it("サジェスト用の取得では町字マスターだけを更新する", async () => {
  const dir = await testDir();
  const data = `${header}\n${rows}`;
  await writeFile(join(dir, postal), "previous");
  const fetchZip = vi.fn().mockResolvedValueOnce(archive(master, data));
  await downloadAbr(dir, fetchZip, true);
  expect(fetchZip).toHaveBeenCalledTimes(1);
  expect(await readFile(join(dir, master), "utf8")).toBe(data);
  expect(await readFile(join(dir, postal), "utf8")).toBe("previous");
});
