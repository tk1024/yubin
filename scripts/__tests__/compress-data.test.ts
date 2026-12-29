import { deflateSync, inflateSync } from "fflate";
import { expect, it } from "vitest";
import {
  compressChunks,
  smallestDeflate,
  withCompression,
} from "../compress-data";

it("並列圧縮の完了順によらずチャンクの順序と内容を保つ", async () => {
  const chunks = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `県${i}`,
      deflateSync(new TextEncoder().encode(`中央区晴海${i}`.repeat(8)), {
        level: 0,
      }),
    ]),
  );
  const packed = await withCompression((compress) =>
    compressChunks(chunks, compress),
  );
  expect(Object.keys(packed)).toEqual(Object.keys(chunks));
  for (const [key, original] of Object.entries(chunks)) {
    expect(packed[key].length).toBeLessThan(original.length);
    expect(inflateSync(packed[key])).toEqual(inflateSync(original));
  }
});

it("圧縮後に大きくなるブロックは従来のDEFLATEを使う", async () => {
  const raw = new Uint8Array(100);
  const original = deflateSync(raw);
  const bigger = async (bytes: Uint8Array) => deflateSync(bytes, { level: 0 });
  expect((await compressChunks({ a: original }, bigger)).a).toBe(original);
  expect(await smallestDeflate(bigger)(raw)).toEqual(original);
});

it("復元内容が異なる場合と圧縮失敗時はビルドを失敗させる", async () => {
  const data = { a: deflateSync(new Uint8Array(1024), { level: 0 }) };
  await expect(
    compressChunks(data, async () => deflateSync(Uint8Array.of(1))),
  ).rejects.toThrow();
  await expect(
    compressChunks(data, async () => {
      throw new Error("failed");
    }),
  ).rejects.toThrow("failed");
});
