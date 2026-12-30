import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { transformSync } from "esbuild";
import type { SourceFile } from "typescript/ast";
import { API, formatDiagnostics, type Program } from "typescript/sync";

const dictionaries = new Set<string>();

// JS と型宣言の両方で、相対参照と共有辞書の参照だけを書き換える。
function resolveImports(file: SourceFile, ext: string, program: Program) {
  let text = file.text;
  for (const ref of [...file.imports].reverse()) {
    const name = ref.getText(file).slice(1, -1);
    if (!name.startsWith(".")) continue;
    const dict = name.match(/__generated__\/(\w+)\.cjs$/)?.[1];
    if (dict) dictionaries.add(dict);
    else if (!program.getSourceFile(join(dirname(file.fileName), `${name}.ts`)))
      throw new Error(
        `Expected an extensionless TypeScript import in ${file.fileName}: ${name}`,
      );
    const path = dict ? `#dict/${dict}` : `${name}.${ext}`;
    text =
      text.slice(0, ref.getStart(file) + 1) +
      path +
      text.slice(ref.getEnd() - 1);
  }
  return text;
}

using api = new API();
const config = api.parseConfigFile("tsconfig.build.json");
if (config.errors.length)
  throw new Error(formatDiagnostics(config.errors, api));
const program = api.createProgram(config.fileNames, config.options);
const result = program.emitToString();
if (result.emitSkipped)
  throw new Error(formatDiagnostics(result.diagnostics, api));

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/data", { recursive: true });

// 入口間で辞書のキャッシュを共有するため、モジュール単位で出力する。
for (const [path, output] of result.outputFiles) {
  const source =
    output.sourceFileName && program.getSourceFile(output.sourceFileName);
  if (!source || !path.endsWith(".d.ts"))
    throw new Error(`Unexpected declaration: ${path}`);
  const target = path.slice(0, -".d.ts".length);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, output.text);
  // 型宣言の相対参照も src 側のモジュールに照らして検査する。
  using declaration = api.createSourceFile(
    source.fileName.replace(/\.ts$/, ".d.ts"),
    output.text,
  );
  for (const ext of ["mjs", "cjs"]) {
    // Worker の URL はバンドラーが import.meta.url を基準に解決する。
    if (
      ext === "cjs" &&
      relative("src", source.fileName).startsWith(`async${sep}`)
    )
      continue;
    const { code } = transformSync(resolveImports(source, ext, program), {
      sourcefile: source.fileName,
      loader: "ts",
      format: ext === "cjs" ? "cjs" : "esm",
      target: "es2020",
    });
    if (code.trim()) writeFileSync(`${target}.${ext}`, code);
    writeFileSync(
      `${target}.d.${ext[0]}ts`,
      resolveImports(declaration.sourceFile, ext, program),
    );
  }
}

for (const dict of dictionaries) {
  for (const ext of ["bin", "cjs", "mjs"]) {
    const file = `${dict}.${ext}`;
    copyFileSync(`src/__generated__/${file}`, `dist/data/${file}`);
  }
}

for (const ext of ["cjs", "mjs"]) {
  const file = `kotopack.${ext}`;
  copyFileSync(`src/__generated__/${file}`, `dist/data/${file}`);
}
