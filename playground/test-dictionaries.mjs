import { readFileSync } from "node:fs";

// Vite が埋め込む辞書の先頭バイトを照合し、共有チャンクへの混入も検出する。
const prefixes = ["address", "chunks", "kana", "offices", "reverse"].map(
  (name) => {
    const bytes = readFileSync(
      new URL(`../dist/data/${name}.bin`, import.meta.url),
    );
    return [name, bytes.subarray(0, 96).toString("base64")];
  },
);

export async function loadedDictionaries(scripts) {
  const sources = await Promise.all(scripts.map((script) => script.text()));
  return prefixes
    .filter(([, prefix]) => sources.some((source) => source.includes(prefix)))
    .map(([name]) => name);
}
