import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { unzipSync } from "fflate";

// GitHub の公開ソースと照合した ZIP だけを使用する。キャッシュも毎回検査する。
const revision = "8334b8645c54d139c02df1f1b33e42c49d3b94ac";
const sha256 =
  "7b6d95288d479366cae2f4789ed2dc8512037f711b484546e22d1f46aa24bd6b";

function verifySource(bytes: Uint8Array) {
  if (createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw new Error(`Kotopack source checksum mismatch (${revision})`);
}

export async function extractKotopack(dir: string, request = fetch) {
  const name = `kotopack-${revision}`;
  const cache = join(dirname(dir), `${name}.zip`);
  let bytes: Uint8Array;
  if (existsSync(cache)) {
    bytes = readFileSync(cache);
    verifySource(bytes);
  } else {
    const response = await request(
      `https://codeload.github.com/tk1024/kotopack/zip/${revision}`,
      { redirect: "error", signal: AbortSignal.timeout(60_000) },
    );
    if (!response.ok)
      throw new Error(`Kotopack download: HTTP ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
    verifySource(bytes);
    const pending = join(dir, "source.zip");
    writeFileSync(pending, bytes);
    renameSync(pending, cache);
  }
  for (const [entry, content] of Object.entries(unzipSync(bytes))) {
    if (!entry.startsWith(`${name}/`)) continue;
    const file = entry.slice(name.length + 1);
    if (
      !/^(?:package\.json|tsconfig\.json|src\/[\w-]+\.ts|vendor\/brotli\/(?:LICENSE|decoder\.(?:d\.ts|js)))$/.test(
        file,
      )
    )
      continue;
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

type Compiler = {
  compileBinary(
    dictionaries: Record<string, Uint8Array>,
    options: { outDir: string },
  ): Promise<{
    runtime: { path: string };
    modules: Record<string, { path: string; dataPath: string }>;
  }>;
};

// yubin のロックファイルに固定した tsc を使い、取得先のインストールスクリプトは実行しない。
export async function withKotopack<T>(
  build: (compiler: Compiler, output: string) => Promise<T>,
) {
  const raw = resolve("raw");
  mkdirSync(raw, { recursive: true });
  const dir = mkdtempSync(join(raw, ".kotopack-"));
  try {
    await extractKotopack(dir);
    const load = createRequire(join(dir, "package.json"));
    const tsc = join(
      dirname(load.resolve("typescript/package.json")),
      "bin",
      "tsc",
    );
    execFileSync(process.execPath, [tsc, "-p", dir], { stdio: "inherit" });
    return await build(load("./dist/binary.js"), join(dir, "output"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
