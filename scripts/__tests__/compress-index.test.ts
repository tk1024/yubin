import { deflateSync, unzipSync, zipSync } from "fflate";
import { expect, it } from "vitest";
import { compressIndex } from "../compress-index";

it("Buffer の ZIP を並列圧縮し、完了順によらず元の順序と内容を保つ", async () => {
  const files = {
    lengths: new Uint8Array(2048).fill(5),
    prefixes: new Uint8Array(32),
    suffixes: new TextEncoder().encode("東京都中央区晴海".repeat(256)),
  };
  const original = Buffer.from(zipSync(files, { level: 0 }));
  const jobs: (() => void)[] = [];
  const pending = compressIndex(
    original,
    (raw) =>
      new Promise((resolve) => {
        jobs.push(() => resolve(deflateSync(raw)));
      }),
  );
  expect(jobs).toHaveLength(3);
  for (const complete of jobs.reverse()) complete();
  const packed = await pending;
  expect(packed.length).toBeLessThan(original.length);
  expect(Object.entries(unzipSync(packed))).toEqual(Object.entries(files));
  const again = await compressIndex(original, async (raw) => deflateSync(raw));
  expect(again).toEqual(packed);
});

it("再圧縮で小さくならなければ元の ZIP を返す", async () => {
  const original = zipSync({ lengths: new Uint8Array([1]) });
  expect(await compressIndex(original, async (raw) => deflateSync(raw))).toBe(
    original,
  );
});

it("元の内容を復元できない圧縮結果を拒否する", async () => {
  const original = zipSync({ lengths: new Uint8Array([1]) });
  await expect(
    compressIndex(original, async () => deflateSync(new Uint8Array([2]))),
  ).rejects.toThrow();
});
