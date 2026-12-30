import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { transformSync } from "esbuild";
import ts from "typescript";

const config = ts.getParsedCommandLineOfConfigFile(
  "tsconfig.json",
  { emitDeclarationOnly: true, declarationMap: false, noEmitOnError: true },
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(d) {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    },
  },
);
if (!config) throw new Error("Missing tsconfig");
const entries = ["index", "lite", "normalize", "suggest", "reverse"].map(
  (name) => `src/${name}.ts`,
);
const program = ts.createProgram({
  rootNames: entries,
  options: config.options,
  configFileParsingDiagnostics: config.errors,
});
const dictionaries = new Set<string>();

// 相対参照は JS と型宣言で同じ拡張子に揃え、辞書は package.json の imports に委ねる。
// TypeScript が検出した参照だけを末尾から置換して元の位置を保つ。
function resolveImports(text: string, ext: string, dir: string) {
  const refs = ts.preProcessFile(text).importedFiles;
  for (const { fileName, pos, end } of refs.reverse()) {
    if (!fileName.startsWith(".")) continue;
    const dict = fileName.match(/__generated__\/(\w+)\.cjs$/)?.[1];
    if (dict) dictionaries.add(dict);
    else if (!program.getSourceFile(join(dir, `${fileName}.ts`)))
      throw new Error(
        `Expected an extensionless TypeScript import in ${dir}: ${fileName}`,
      );
    const path = dict ? `#dict/${dict}` : `${fileName}.${ext}`;
    text = text.slice(0, pos + 1) + path + text.slice(end + 1);
  }
  return text;
}

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/data", { recursive: true });

// 公開 API から参照するファイルだけを個別に出力し、通常版と軽量版でキャッシュを共有する。
const result = program.emit(undefined, (path, types, _bom, _error, sources) => {
  const source = sources?.[0];
  const name = relative("src", path).replace(/\.d\.ts$/, "");
  if (!source || name.startsWith("..") || !path.endsWith(".d.ts"))
    throw new Error(`Unexpected declaration: ${path}`);
  const dir = dirname(source.fileName);
  const target = `dist/${name}`;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(`${target}.d.ts`, types);
  for (const ext of ["mjs", "cjs"]) {
    const { code } = transformSync(resolveImports(source.text, ext, dir), {
      sourcefile: source.fileName,
      loader: "ts",
      format: ext === "cjs" ? "cjs" : "esm",
      target: "es2020",
    });
    if (code.trim()) writeFileSync(`${target}.${ext}`, code);
    writeFileSync(`${target}.d.${ext[0]}ts`, resolveImports(types, ext, dir));
  }
});
if (result.emitSkipped)
  throw new Error(
    ts.formatDiagnostics(result.diagnostics, {
      ...ts.sys,
      getCanonicalFileName: (path) => path,
      getNewLine: () => "\n",
    }),
  );
for (const dict of dictionaries) {
  for (const ext of ["bin", "cjs", "mjs"]) {
    const file = `${dict}.${ext}`;
    copyFileSync(`src/__generated__/${file}`, `dist/data/${file}`);
  }
}
