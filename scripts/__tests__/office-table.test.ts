import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { createOfficeTable } from "../../src/address/office-table";
import { officeData } from "../office-data";

function setup(
  lines = [
    "01101,,本 社,北海道,札幌市,北一条東,１,0600001,060,札幌,0,0,0",
    "01101,,本社,北海道,札幌市,北二条東,２,0010000,001,札幌,0,0,0",
    "01101,,別館,北海道,札幌市,北三条東,３,0010000,001,札幌,0,0,0",
    "01101,,第一別館,北海道,札幌市,北四条東,４,0600001,060,札幌,0,0,0",
  ],
) {
  const dir = mkdtempSync(join(tmpdir(), "office-table-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "JIGYOSYO.CSV"), lines.join("\n"));
  const bytes = officeData(dir);
  const load = vi.fn(() => bytes);
  return { table: createOfficeTable(load), load, bytes };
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
  expect(load).toHaveBeenCalledTimes(1);
});

it("同一番号の順引きで採用した事業所名の長さを使い、同じ長さなら最後の行を返す", () => {
  const { table, load } = setup();
  expect(table.lookup(4, "0600001")[0]).toBe("第一別館");
  expect(table.lookup(2, "0010000")).toBe(table.byName("別館")[0]);
  expect(table.byName("本社")).toHaveLength(2);
  expect(load).toHaveBeenCalledTimes(1);
});

it("未登録の社名と不正な辞書参照を区別する", () => {
  const { table } = setup();
  expect(table.byName("未知")).toEqual([]);
  expect(table.byName("未登録")).toEqual([]);
  expect(() => table.lookup(2, "0000000")).toThrow(/Invalid office reference/);
  expect(() => table.lookup(3, "0010000")).toThrow(/Invalid office reference/);
});

it("空の事業所名では辞書を展開しない", () => {
  const { table, load } = setup();
  expect(table.byName("　")).toEqual([]);
  expect(load).not.toHaveBeenCalled();
});

it("1件だけの辞書でも社名の引用符やカンマをそのまま復元する", () => {
  const { table } = setup([
    '13101,,"丸の内""A,B""",東京都,千代田区,丸の内,,0000001,000,東京,0,0,0',
  ]);
  expect(table.byName('丸の内"A,B"')).toEqual([
    ['丸の内"A,B"', "東京都", "千代田区丸の内", "0000001"],
  ]);
});

it("長い共通部分やサロゲートペアをまたぐ参照でも住所と社名を欠落させない", () => {
  const city = "あ".repeat(14) + "𠮷".repeat(128);
  const { table } = setup([
    `13101,,${city}本社,東京都,${city},𠮷町,１,9999999,999,東京,0,0,0`,
    `13101,,${city}支店,東京都,${city},𠮸町,２,0000000,000,東京,0,0,0`,
  ]);
  expect(table.lookup(city.length + 2, "0000000")).toEqual([
    `${city}支店`,
    "東京都",
    `${city}𠮸町２`,
    "0000000",
  ]);
});

it("同じ都道府県が再び現れても候補順と北海道だけの別名を保つ", () => {
  const { table } = setup([
    "01101,,支店,北海道,札幌市,北二十一条東,１,0600001,060,札幌,0,0,0",
    "13101,,支店,東京都,千代田区,北二十一条東,２,1000002,100,東京,0,0,0",
    "01101,,支店,北海道,札幌市,北十条東,３,0600003,060,札幌,0,0,0",
  ]);
  expect(table.byName("支店")).toEqual([
    ["支店", "北海道", "札幌市北二十一条東１", "0600001", "札幌市北21条東１"],
    ["支店", "東京都", "千代田区北二十一条東２", "1000002"],
    ["支店", "北海道", "札幌市北十条東３", "0600003", "札幌市北10条東３"],
  ]);
});

it("辞書の欠損を検出し、読み込みに失敗した結果をキャッシュしない", () => {
  const { bytes } = setup();
  const load = vi.fn(() => bytes).mockReturnValueOnce(bytes.subarray(0, -1));
  const table = createOfficeTable(load);
  expect(() => table.byName("本社")).toThrow("Invalid office text");
  expect(table.byName("本社")).toHaveLength(2);
});
