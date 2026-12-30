import { createHash } from "node:crypto";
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
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import { createOfficeTable } from "../../src/address/office-table";
import { decodeRules } from "../../src/address/rules";
import { createAddressSearch } from "../../src/address/search";
import { chunkReader } from "../../src/dictionary";
import { createKanaReader } from "../../src/kana";
import { createPostalTable } from "../../src/parse-chunk";
import { createPostalBlocks } from "../../src/postal-columns";
import { buildData } from "../build-data";
import { townUrl } from "../download-abr";
import { stageDictionaries } from "../stage-dictionaries";
import { packTowns } from "../town-snapshot";
import { dictionaries as names } from "../write-dictionary";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    renameSync: vi.fn(fs.renameSync),
  };
});

const manifest = {
  entries: 1,
  sources: ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: "a".repeat(64),
  })),
};

async function generate(dir: string) {
  for (const name of names) {
    for (const ext of ["bin", "cjs", "mjs", "d.cts"])
      writeFileSync(join(dir, `${name}.${ext}`), Uint8Array.of(1));
  }
  for (const ext of ["cjs", "mjs"])
    writeFileSync(join(dir, `kotopack.${ext}`), "decoder");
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

function writePostalCsv(raw: string) {
  writeFileSync(
    join(raw, "utf_ken_all.csv"),
    "26104,604,6040094,キョウトフ,キョウトシナカギョウク,カメヤチョウ,京都府,京都市中京区,亀屋町,0,0,0,0,0,0",
  );
  writeFileSync(
    join(raw, "JIGYOSYO.CSV"),
    "26104,ユウビンキョク,郵便局,京都府,京都市中京区,亀屋町,１,6049999,604,中京,0,0,0",
  );
}

it.each([
  true,
  false,
])("町字の読み込みに失敗しても既存の辞書と取得記録を維持する（既存 %s）", async (existing) => {
  const { root, raw, unchanged } = setup(existing);
  writePostalCsv(raw);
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

it.each([
  "reverse.mjs",
  "kotopack.cjs",
  "kotopack.mjs",
])("%s が欠けたら反映せず、再実行で一式を更新する", async (missing) => {
  const { root, dir, record, unchanged } = setup(true);
  await expect(
    stageDictionaries(root, async (next) => {
      const result = await generate(next);
      rmSync(join(next, missing));
      return result;
    }),
  ).rejects.toThrow(missing);
  unchanged();
  writeFileSync(join(dir, "other"), "keep");
  await stageDictionaries(root, generate);
  expect(readFileSync(join(dir, "other"), "utf8")).toBe("keep");
  expect(JSON.parse(readFileSync(record, "utf8"))).toEqual(manifest);
  for (const name of names) {
    expect(readFileSync(join(dir, `${name}.bin`))).toEqual(Buffer.from([1]));
  }
});

it("復旧に失敗したら両方の原因を示し、再実行でも退避ファイルを維持する", async () => {
  const { root, raw, dir } = setup(true);
  const stage = join(raw, ".dictionary-build");
  const rename = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (to === dir) throw new Error("publish failed");
    if (to === join(stage, "postal-data.json"))
      throw new Error("rollback failed");
    rename.renameSync(from, to);
  });
  onTestFinished(() => {
    vi.mocked(renameSync).mockReset();
  });
  await expect(stageDictionaries(root, generate)).rejects.toMatchObject({
    message: expect.stringContaining(stage),
    errors: [new Error("publish failed"), new Error("rollback failed")],
  });
  await expect(stageDictionaries(root, generate)).rejects.toThrow(
    "docs/development.md",
  );
  expect(readFileSync(join(stage, "previous.json"), "utf8")).toBe("old");
  expect(readFileSync(join(stage, "previous", "chunks.bin"), "utf8")).toBe(
    "chunks.bin",
  );
});

it("スナップショットと中間データから同じ5辞書と取得記録を生成する", async () => {
  const { root, raw, dir, record } = setup(false);
  writePostalCsv(raw);
  const town = {
    prefecture: "京都府",
    county: "",
    city: "京都市",
    ward: "中京区",
    town: "亀屋町",
  };
  const snapshots = join(root, "snapshots");
  mkdirSync(snapshots);
  const { bytes, ...meta } = await packTowns([town]);
  writeFileSync(join(snapshots, "towns.jsonl.br"), bytes);
  writeFileSync(
    join(snapshots, "towns.json"),
    JSON.stringify({ ...meta, url: townUrl }),
  );
  await buildData(root, "snapshot");
  const read = (name: string) => readFileSync(join(dir, `${name}.bin`));
  const files = names.map(read);
  const sources = ["utf_ken_all.csv", "JIGYOSYO.CSV"].map((file) => ({
    file,
    sha256: createHash("sha256")
      .update(readFileSync(join(raw, file)))
      .digest("hex"),
  }));
  expect(JSON.parse(readFileSync(record, "utf8"))).toEqual({
    entries: 2,
    sources,
  });
  rmSync(snapshots, { recursive: true });
  writeFileSync(
    join(raw, "addresses.jsonl"),
    [
      JSON.stringify({ source: "town", ...town }),
      JSON.stringify({ source: "manifest", counts: { town: 1 } }),
    ].join("\n"),
  );
  await buildData(root, "json");
  expect(names.map(read)).toEqual(files);
  expect(JSON.parse(readFileSync(record, "utf8"))).toEqual({
    entries: 2,
    sources,
  });
  const from = createRequire(join(dir, "test.cjs"));
  const load = (name: string): (() => Uint8Array) => from(`./${name}.cjs`).load;
  const offices = createOfficeTable(load("offices"));
  const blocks = createPostalBlocks(load("chunks"));
  const lookup = createPostalTable(
    blocks,
    offices.lookup,
    createKanaReader(load("kana"), blocks, offices.lookup),
  );
  expect(lookup("6040094")).toMatchObject({
    town: "亀屋町",
    townKana: "カメヤチョウ",
  });
  expect(lookup("6049999")).toMatchObject({ companyName: "郵便局" });
  const index = createAddressSearch(load("address"));
  const reverse = chunkReader(load("reverse"))("京都府");
  assert.isDefined(reverse);
  const rules = decodeRules(reverse, index.getDictionary().addressAt);
  expect(rules.get("京都府京都市中京区亀屋町")?.[0][0]).toBe("6040094");

  // 別ビルドや破損した同じ長さのファイルを辞書として解釈しない。
  for (const name of names) {
    const bytes = read(name);
    bytes[0] ^= 1;
    writeFileSync(join(dir, `${name}.bin`), bytes);
    expect(load(name)).toThrow("Wrong dictionary block");
  }
});
