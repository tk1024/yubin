import { deepStrictEqual } from "node:assert";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { transformSync } from "esbuild";
import { withKotopack } from "./kotopack";

// 先頭の1行は [検索キー, バイト数] の配列。後ろに同じ順番でデータを連結する。
export function packChunks(chunks: Record<string, Uint8Array>) {
  const entries = Object.entries(chunks);
  const index = entries.map(([key, bytes]) => [key, bytes.length]);
  return Buffer.concat([
    Buffer.from(`${JSON.stringify(index)}\n`),
    ...entries.map(([, bytes]) => bytes),
  ]);
}

export const dictionaries = [
  "chunks",
  "kana",
  "offices",
  "address",
  "reverse",
] as const;
type Dictionary = (typeof dictionaries)[number];

// ブラウザでは esbuild / webpack は bytes、Vite はインラインの data URL を渡す。
function browser(name: string) {
  return `import data from "./${name}.bin?url&inline" with { type: "bytes" };
export function load() {
  if (typeof data !== "string") return open(data);
  if (!data.startsWith("data:")) throw new Error("Expected an inline dictionary");
  const text = data.slice(data.indexOf(",") + 1);
  if (Uint8Array.fromBase64) return open(Uint8Array.fromBase64(text));
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return open(bytes);
}
`;
}

function node(name: string) {
  return `const { readFileSync } = require("node:fs");
const { join } = require("node:path");
module.exports.load = () => module.exports.open(readFileSync(join(__dirname, "${name}.bin")));
`;
}

export async function writeDictionaries(
  dir: string,
  data: Record<Dictionary, Uint8Array>,
) {
  await withKotopack(async ({ compileBinary }, outDir) => {
    const { modules, runtime } = await compileBinary(data, { outDir });
    const source = readFileSync(runtime.path, "utf8");
    // 各入口で復元器を共有する。Google Brotli のライセンスも両形式に残す。
    for (const format of ["cjs", "esm"] as const) {
      const { code } = transformSync(source, {
        format,
        target: "es2020",
        minifySyntax: true,
        legalComments: "inline",
      });
      writeFileSync(
        join(dir, format === "cjs" ? "kotopack.cjs" : "kotopack.mjs"),
        code,
      );
    }
    const load = createRequire(resolve(dir, "verify.cjs"));
    for (const name of dictionaries) {
      const { path, dataPath } = modules[name];
      const target = join(dir, name);
      const reader = readFileSync(path, "utf8");
      const dependency = JSON.stringify(`./${basename(runtime.path)}`);
      if (!reader.includes(dependency))
        throw new Error("Unexpected Kotopack reader");
      const esm = reader.replace(dependency, '"./kotopack.mjs"');
      const cjs = transformSync(
        reader.replace(dependency, '"./kotopack.cjs"'),
        {
          format: "cjs",
          target: "es2020",
        },
      );
      copyFileSync(dataPath, `${target}.bin`);
      writeFileSync(`${target}.d.cts`, "export function load(): Uint8Array;\n");
      writeFileSync(`${target}.cjs`, cjs.code + node(name));
      writeFileSync(`${target}.mjs`, esm + browser(name));
      // 切り替え前に配布するローダーとファイルの組を検査する。
      const file = `./${name}.cjs`;
      try {
        deepStrictEqual(load(file).load(), new Uint8Array(data[name]));
      } finally {
        // 同じ作業ディレクトリでの再生成でも、前の版のメタデータを使わない。
        delete load.cache[load.resolve(file)];
      }
    }
  });
}
