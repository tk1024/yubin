import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { buildData } from "../build-data";
import { stageDictionaries } from "../stage-dictionaries";
import { writeDictionary } from "../write-dictionary";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, renameSync: vi.fn(fs.renameSync) };
});

const names = ["chunks", "kana", "offices", "address", "reverse"];
const manifest = {
  entries: 1,
  sources: ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: "a".repeat(64),
  })),
};

async function generate(dir: string) {
  for (const name of names) writeDictionary(dir, name, Uint8Array.of(1));
  return manifest;
}

function setup(existing: boolean) {
  const root = mkdtempSync(join(tmpdir(), "yubin-build-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const raw = join(root, "raw");
  const dir = join(root, "src", "__generated__");
  const record = join(root, "postal-data.json");
  mkdirSync(raw);
  mkdirSync(join(root, "src"));
  if (existing) {
    mkdirSync(dir);
    for (const name of names) {
      for (const ext of ["bin", "cjs", "mjs", "d.cts"]) {
        const file = `${name}.${ext}`;
        writeFileSync(join(dir, file), file);
      }
    }
    writeFileSync(record, "old");
  }
  function unchanged() {
    expect(existsSync(join(raw, ".dictionary-build"))).toBe(false);
    expect(existsSync(dir)).toBe(existing);
    expect(existsSync(record)).toBe(existing);
    if (!existing) return;
    expect(readFileSync(record, "utf8")).toBe("old");
    expect(readdirSync(dir)).toHaveLength(20);
    for (const file of readdirSync(dir)) {
      expect(readFileSync(join(dir, file), "utf8")).toBe(file);
    }
  }
  return { root, raw, dir, record, unchanged };
}

it.each([
  true,
  false,
])("後半で町字の読み込みに失敗しても先に生成した辞書を反映しない（既存 %s）", async (existing) => {
  const { root, raw, unchanged } = setup(existing);
  writeFileSync(
    join(raw, "utf_ken_all.csv"),
    "26104,604,6040094,,,,京都府,京都市中京区,亀屋町,0,0,0,0,0,0",
  );
  writeFileSync(
    join(raw, "JIGYOSYO.CSV"),
    "26104,,郵便局,京都府,京都市中京区,亀屋町,１,6049999,604,中京,0,0,0",
  );
  writeFileSync(join(raw, "addresses.jsonl"), "");
  await expect(buildData(root, "json")).rejects.toThrow(
    "empty address dictionary",
  );
  unchanged();
});

it.each([
  true,
  false,
])("最後の辞書切り替えに失敗したら取得記録も元に戻す（既存 %s）", async (existing) => {
  const { root, dir, unchanged } = setup(existing);
  const rename = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (to === dir && String(from).endsWith("next"))
      throw new Error("rename failed");
    rename.renameSync(from, to);
  });
  onTestFinished(() => {
    vi.mocked(renameSync).mockReset();
  });
  await expect(stageDictionaries(root, generate)).rejects.toThrow(
    "rename failed",
  );
  unchanged();
});

it("ローダーが欠けたら反映せず、再実行で一式を更新する", async () => {
  const { root, dir, record, unchanged } = setup(true);
  await expect(
    stageDictionaries(root, async (next) => {
      const result = await generate(next);
      rmSync(join(next, "reverse.mjs"));
      return result;
    }),
  ).rejects.toThrow(/reverse.mjs/);
  unchanged();
  writeFileSync(join(dir, "other"), "keep");
  await stageDictionaries(root, generate);
  expect(readFileSync(join(dir, "other"), "utf8")).toBe("keep");
  expect(JSON.parse(readFileSync(record, "utf8"))).toEqual(manifest);
  for (const name of names) {
    expect(readFileSync(join(dir, `${name}.bin`))).toEqual(Buffer.from([1]));
  }
});
