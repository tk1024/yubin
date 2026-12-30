// ビルド済みの配布物を検査する。指定した tarball は公開用にそのまま残す。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pack, unpack } from "@publint/pack";

async function check(tarball) {
  const { files } = await unpack(readFileSync(tarball));
  const contents = new Map(files.map(({ name, data }) => [name, data]));
  const manifest = JSON.parse(
    new TextDecoder().decode(contents.get("package/package.json")),
  );
  const local = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(manifest.name, "yubin");
  assert.equal(manifest.version, local.version);
  assert.deepEqual(manifest.dependencies ?? {}, {});
  assert.deepEqual(manifest.exports, local.exports);
  assert.deepEqual(manifest.imports, local.imports);
  assert.deepEqual(Object.keys(manifest.exports).sort(), [
    ".",
    "./async",
    "./async/lite",
    "./async/reverse",
    "./async/suggest",
    "./lite",
    "./normalize",
    "./reverse",
    "./suggest",
  ]);

  // check-dist が確認したコードと辞書を、同じ組み合わせで配布する。
  function checkFile(path) {
    const data = contents.get(`package/${path}`);
    assert.ok(data?.length, `Missing or empty: ${path}`);
    assert.ok(
      readFileSync(path).equals(data),
      `Package does not match build: ${path}`,
    );
  }
  checkFile("postal-data.json");
  checkFile("DATA-LICENSES.md");
  for (const ext of ["cjs", "mjs"]) {
    const path = `dist/data/kotopack.${ext}`;
    checkFile(path);
    const decoder = new TextDecoder().decode(contents.get(`package/${path}`));
    assert.match(decoder, /Brotli Authors/);
    assert.match(decoder, /Permission is hereby granted/);
  }
  for (const dict of ["chunks", "kana", "offices", "address", "reverse"]) {
    checkFile(`dist/data/${dict}.bin`);
  }
  for (const entry of readdirSync("dist", {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    checkFile(join(entry.parentPath, entry.name).split(sep).join("/"));
  }

  // 0.2.5 のように圧縮辞書が巨大な文字列として JS に戻った場合に検出する。
  for (const { name, data } of files) {
    if (/\.[cm]?js$/.test(name)) {
      assert.ok(
        data.length <= 64 * 1024,
        `Unexpectedly large JavaScript file: ${name}`,
      );
    }
  }
  execFileSync("publint", ["--strict", "--level", "warning", tarball], {
    stdio: "inherit",
  });
  // 既存の同期 API は CommonJS も対象。Worker の入口だけはブラウザ向け ESM。
  const asyncPaths = Object.keys(local.exports).filter((path) =>
    path.startsWith("./async"),
  );
  const checkTypes = (...args) =>
    execFileSync("attw", [tarball, "--no-definitely-typed", ...args], {
      stdio: "inherit",
    });
  checkTypes("--exclude-entrypoints", ...asyncPaths);
  checkTypes("--profile", "esm-only", "--entrypoints", ...asyncPaths);
}

if (process.argv[2]) {
  await check(resolve(process.argv[2]));
} else {
  const destination = mkdtempSync(join(tmpdir(), "yubin-package-"));
  try {
    await check(await pack(".", { destination, ignoreScripts: true }));
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
}
