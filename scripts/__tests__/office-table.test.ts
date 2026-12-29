import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { createOfficeTable } from "../../src/address/office-table";
import { officeData } from "../office-data";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "office-table-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "JIGYOSYO.CSV"),
    [
      "01101,,本 社,北海道,札幌市,北一条東,１,0600001,060,札幌,0,0,0",
      "01101,,本社,北海道,札幌市,北二条東,２,0010000,001,札幌,0,0,0",
      "01101,,別館,北海道,札幌市,北三条東,３,0010000,001,札幌,0,0,0",
      "01101,,第一別館,北海道,札幌市,北四条東,４,0600001,060,札幌,0,0,0",
    ].join("\n"),
  );
  const chunks = officeData(dir);
  const load = vi.fn((key: string) => chunks[Number(key)]);
  return { table: createOfficeTable(load), load };
}

it("逆引きで元の表記・同名の候補順・条の別名を保持し、順引きと展開済みの行を共有する", () => {
  const { table, load } = setup();
  expect(load).not.toHaveBeenCalled();
  const rows = table.byName("本　社");
  expect(rows).toEqual([
    ["本 社", "北海道", "札幌市北一条東１", "0600001", "札幌市北1条東１"],
    ["本社", "北海道", "札幌市北二条東２", "0010000", "札幌市北2条東２"],
  ]);
  expect(table.lookup(2, "0600001")).toBe(rows[0]);
  expect(load.mock.calls).toEqual([["2"], ["0"]]);
});

it("同一番号の順引きで採用した事業所名の長さを使い、同じ長さなら最後の行を返す", () => {
  const { table, load } = setup();
  expect(table.lookup(4, "0600001")[0]).toBe("第一別館");
  expect(load.mock.calls).toEqual([["4"], ["0"]]);
  expect(table.lookup(2, "0010000")).toBe(table.byName("別館")[0]);
  expect(table.byName("本社")).toHaveLength(2);
  expect(load.mock.calls).toEqual([["4"], ["0"], ["2"]]);
});

it("未登録の社名と不正な辞書参照を区別する", () => {
  const { table } = setup();
  expect(table.byName("未知")).toEqual([]);
  expect(table.byName("未登録")).toEqual([]);
  expect(() => table.lookup(2, "0000000")).toThrow(/Invalid office reference/);
  expect(() => table.lookup(3, "0010000")).toThrow(/Invalid office reference/);
});

it("空の事業所名や未登録の長さでは文字辞書を展開しない", () => {
  const { table, load } = setup();
  expect(table.byName("　")).toEqual([]);
  expect(table.byName("未登録")).toEqual([]);
  expect(load.mock.calls).toEqual([["3"]]);
});

it("文字辞書の欠損を検出する", () => {
  const { load } = setup();
  const table = createOfficeTable((key) =>
    key === "0" ? undefined : load(key),
  );
  expect(() => table.byName("本社")).toThrow("Missing office alphabet");
});
