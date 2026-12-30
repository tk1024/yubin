import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { stageFiles } from "../stage-files";
import { writeTownSnapshot } from "../town-snapshot";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, renameSync: vi.fn(fs.renameSync) };
});

const snapshot = "towns.jsonl.br";
const manifest = "towns.json";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yubin-stage-"));
  const stage = join(dir, ".towns-update");
  onTestFinished(() => {
    vi.mocked(renameSync).mockReset();
    rmSync(dir, { recursive: true, force: true });
  });
  function update(version: number) {
    return writeTownSnapshot(
      dir,
      Uint8Array.of(version),
      JSON.stringify({ version }),
    );
  }
  function verify(version: number) {
    expect(readFileSync(join(dir, snapshot))).toEqual(Buffer.of(version));
    expect(JSON.parse(readFileSync(join(dir, manifest), "utf8"))).toEqual({
      version,
    });
    expect(existsSync(stage)).toBe(false);
  }
  return { dir, stage, update, verify };
}

it("初回も再取得時もスナップショットとメタデータを一緒に更新する", async () => {
  const { update, verify } = fixture();
  for (const version of [1, 2]) {
    await update(version);
    verify(version);
  }
});

it.each([
  true,
  false,
])("2件目の切り替えに失敗したら反映前に戻す（既存 %s）", async (existing) => {
  const { dir, stage, update, verify } = fixture();
  if (existing) await update(1);
  const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (from === join(stage, manifest)) {
      expect(readFileSync(join(dir, snapshot))).toEqual(Buffer.of(2));
      throw new Error("switch failed");
    }
    fs.renameSync(from, to);
  });
  await expect(update(2)).rejects.toThrow("switch failed");
  if (existing) verify(1);
  else expect(readdirSync(dir)).toEqual([]);
});

it("巻き戻しが失敗した後は退避を維持し、次の更新を開始しない", async () => {
  const { dir, stage, update } = fixture();
  await update(1);
  const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (from === join(stage, manifest)) throw new Error("switch failed");
    if (from === join(dir, snapshot) && to === join(stage, snapshot))
      throw new Error("rollback failed");
    fs.renameSync(from, to);
  });
  await expect(update(2)).rejects.toMatchObject({
    message: expect.stringContaining(stage),
    errors: [new Error("switch failed"), new Error("rollback failed")],
  });
  await expect(update(3)).rejects.toThrow(stage);
  expect(readFileSync(join(stage, `${snapshot}.previous`))).toEqual(
    Buffer.of(1),
  );
  expect(readFileSync(join(stage, `${manifest}.previous`), "utf8")).toBe(
    '{"version":1}',
  );
});

it("準備中のエラー後に同じ場所で更新をやり直せる", async () => {
  const { dir, stage, update, verify } = fixture();
  await expect(
    stageFiles(dir, "towns", [snapshot, manifest], async () => {
      throw new Error("invalid input");
    }),
  ).rejects.toThrow("invalid input");
  expect(existsSync(stage)).toBe(false);
  await update(1);
  verify(1);
});
