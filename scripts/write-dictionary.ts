import { writeFileSync } from "node:fs";
import { join } from "node:path";

// Node の import と require で同じファイルを参照できるよう名前付き export を静的に列挙する。
export function writeDictionary(
  dir: string,
  name: string,
  values: Record<string, string | Record<string, string>>,
) {
  let js = "",
    types = "";
  for (const [key, value] of Object.entries(values)) {
    js += `exports.${key} = ${JSON.stringify(value)};\n`;
    types += `export const ${key}: ${typeof value === "string" ? "string" : "Record<string, string>"};\n`;
  }
  writeFileSync(join(dir, `${name}.cjs`), js);
  writeFileSync(join(dir, `${name}.d.cts`), types);
}
