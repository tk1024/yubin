import { expect, it } from "vitest";
import { decodeSuffixes } from "../../src/address/suffixes";
import { packSuffixes } from "../pack-suffixes";

function units(n: number) {
  return Array.from({ length: n }, (_, i) => String.fromCharCode(i)).join("");
}

it("頻度順に並べ、同じ頻度なら符号順にする", () => {
  const { alphabet, suffixes } = packSuffixes("CBCAA");
  expect([...alphabet]).toEqual([65, 0, 67, 0, 66, 0]);
  expect([...suffixes]).toEqual([1, 2, 1, 0, 0]);
});

it("1バイトと2バイトの境界を復元する", () => {
  const text = units(497);
  const { alphabet, suffixes } = packSuffixes(text);
  expect([...suffixes.slice(239, 243)]).toEqual([239, 240, 0, 240]);
  expect([...suffixes.slice(-4)]).toEqual([240, 255, 241, 0]);
  expect(decodeSuffixes(alphabet, suffixes)).toBe(text);
});

it("空文字、サロゲートペア、全符号単位を復元する", () => {
  for (const text of [
    "",
    "\uFEFF𠮷田町",
    `${"町".repeat(8191)}𠮷`,
    units(4336),
    units(4337),
    units(65536),
  ]) {
    const { alphabet, suffixes } = packSuffixes(text);
    expect(decodeSuffixes(alphabet, suffixes)).toBe(text);
  }
});

it("辞書とIDの欠損、範囲外の参照を検出する", () => {
  const { alphabet } = packSuffixes("町");
  expect(() => decodeSuffixes(alphabet.slice(1), new Uint8Array())).toThrow(
    "alphabet",
  );
  expect(() => decodeSuffixes(alphabet, Uint8Array.of(240))).toThrow(
    "Truncated",
  );
  expect(() => decodeSuffixes(alphabet, Uint8Array.of(1))).toThrow(
    "Invalid suffix ID",
  );
});
