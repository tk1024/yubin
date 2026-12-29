import { expect, it, vi } from "vitest";
import { chunkReader } from "../../src/dictionary";
import { packChunks } from "../write-dictionary";

it("初回にだけ辞書を読み、先頭ゼロやマルチバイトを含むキーでチャンクを参照する", () => {
  const chunks = {
    "001": new Uint8Array([10, 0, 255]),
    東京都: new Uint8Array([128, 10]),
    "12": new Uint8Array([42]),
  };
  const bytes = packChunks(chunks);
  const load = vi.fn(() => bytes);
  const read = chunkReader(load);
  expect(load).not.toHaveBeenCalled();
  for (const [name, expected] of Object.entries(chunks)) {
    const actual = read(name);
    expect([...(actual ?? [])]).toEqual([...expected]);
    expect(actual?.buffer).toBe(bytes.buffer);
  }
  expect(read("1")).toBeUndefined();
  expect(read("toString")).toBeUndefined();
  expect(load).toHaveBeenCalledTimes(1);
});

it("インデックスがない辞書や途中で切れた辞書を拒否する", () => {
  expect(() => chunkReader(() => new Uint8Array())("x")).toThrow(/index/);
  const bytes = packChunks({ x: new Uint8Array([1, 2]) });
  expect(() => chunkReader(() => bytes.subarray(0, -1))("x")).toThrow(/length/);
});
