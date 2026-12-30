import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { extractKotopack } from "../kotopack";

function temp() {
  const root = mkdtempSync(join(tmpdir(), "kotopack-source-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "build");
  mkdirSync(dir);
  return { root, dir };
}

it("固定したコミットのZIPと一致しない応答は展開も保存もしない", async () => {
  const { root, dir } = temp();
  const request = vi.fn().mockResolvedValue(new Response("unexpected"));
  await expect(extractKotopack(dir, request)).rejects.toThrow(/checksum/);
  const url = new URL(request.mock.calls[0][0]);
  expect(url.origin).toBe("https://codeload.github.com");
  expect(url.pathname).toMatch(/^\/tk1024\/kotopack\/zip\/[a-f0-9]{40}$/);
  expect(readdirSync(root)).toEqual(["build"]);
  expect(readdirSync(dir)).toEqual([]);
});

it("ダウンロードに失敗しても、破損したキャッシュがあっても処理を止める", async () => {
  const { root, dir } = temp();
  const request = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 503 }));
  await expect(extractKotopack(dir, request)).rejects.toThrow(/503/);
  const revision = request.mock.calls[0][0].split("/").pop();
  writeFileSync(join(root, `kotopack-${revision}.zip`), "invalid");
  await expect(extractKotopack(dir, request)).rejects.toThrow(/checksum/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(readdirSync(dir)).toEqual([]);
});
