import { writeFileSync } from "node:fs";
import { join } from "node:path";

// 先頭の1行は [検索キー, バイト数] の配列。以降は圧縮済みチャンクをその順に連結する。
export function packChunks(chunks: Record<string, Uint8Array>) {
  const entries = Object.entries(chunks);
  const index = entries.map(([key, bytes]) => [key, bytes.length]);
  return Buffer.concat([
    Buffer.from(`${JSON.stringify(index)}\n`),
    ...entries.map(([, bytes]) => bytes),
  ]);
}

export function writeDictionary(dir: string, name: string, bytes: Uint8Array) {
  const path = join(dir, name);
  writeFileSync(`${path}.bin`, bytes);
  writeFileSync(`${path}.d.cts`, "export function load(): Uint8Array;\n");
  writeFileSync(
    `${path}.cjs`,
    `const { readFileSync } = require("node:fs");
const { join } = require("node:path");
let bytes;
exports.load = () => bytes ??= readFileSync(join(__dirname, "${name}.bin"));
`,
  );
  // esbuild / webpack は bytes、Vite はインラインの data URL として取り込む。
  writeFileSync(
    `${path}.mjs`,
    `import data from "./${name}.bin?url&inline" with { type: "bytes" };
let bytes;
export function load() {
  if (typeof data !== "string") return data;
  if (!data.startsWith("data:")) throw new Error("Expected an inline dictionary");
  if (bytes) return bytes;
  const text = data.slice(data.indexOf(",") + 1);
  if (Uint8Array.fromBase64) return bytes = Uint8Array.fromBase64(text);
  const raw = atob(text);
  bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
`,
  );
}
