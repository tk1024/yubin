import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { readJigyosyo, readKenAll } from "../postal-rows";

const town = "01101,060,0600000,,,,北海道,札幌市中央区,町,0,1,0,1,0,0";
const office = "01101,,会社,北海道,札幌市中央区,町,１,0608611,060,札幌,0,0,0";

function fixture(file: string, ...lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "postal-rows-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, file), lines.join("\r\n"));
  return dir;
}

it("標準番号の各列を真偽値として読む", () => {
  const standard = fixture(
    "utf_ken_all.csv",
    town,
    town.replace("0,1,0,1,0,0", "1,0,1,0,0,0"),
  );
  expect([...readKenAll(standard)]).toMatchObject([
    {
      multiPostalCode: false,
      koazabanchi: true,
      chome: false,
      multiTown: true,
    },
    {
      multiPostalCode: true,
      koazabanchi: false,
      chome: true,
      multiTown: false,
    },
  ]);
});

it("事業所種別を数値として読む", () => {
  const company = fixture(
    "JIGYOSYO.CSV",
    office,
    office.replace("札幌,0", '札幌,"1"'),
  );
  expect([...readJigyosyo(company)].map((row) => row.codeType)).toEqual([0, 1]);
});

it.each([
  [10, "2"],
  [11, ""],
  [12, "01"],
  [13, " 1"],
] as const)("標準番号の不正なフラグを行と列付きで報告する（%i列目）", (column, value) => {
  const fields = town.split(",");
  fields[column - 1] = value;
  const dir = fixture("utf_ken_all.csv", town, fields.join(","));
  expect(() => [...readKenAll(dir)]).toThrow(
    `utf_ken_all.csv:2:${column}: expected 0 or 1`,
  );
});

it("不正な事業所種別を行と列付きで報告する", () => {
  const dir = fixture(
    "JIGYOSYO.CSV",
    office,
    office.replace("札幌,0", "札幌,9"),
  );
  expect(() => [...readJigyosyo(dir)]).toThrow(
    "JIGYOSYO.CSV:2:11: expected 0 or 1",
  );
});
