import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { buildSync } from "esbuild";
import pkg from "../package.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const modules = Object.keys(pkg.exports).map((key) => pkg.name + key.slice(1));

export function bundleSizes() {
  return [...modules, "all"].map((name) => {
    const entries = name === "all" ? modules : [name];
    // 各モジュールの公開 API をすべて残し、共有辞書は一度だけ含める。
    const contents = entries
      .map(
        (id, i) =>
          `import * as m${i} from "${id}"; Object.assign(globalThis, m${i});`,
      )
      .join("\n");
    const { outputFiles } = buildSync({
      stdin: { contents, resolveDir: root },
      bundle: true,
      minify: true,
      platform: "browser",
      target: "es2020",
      logOverride: { "ignored-bare-import": "silent" },
      write: false,
    });
    const data = outputFiles[0].contents;
    return {
      name,
      bytes: data.length,
      gzip: gzipSync(data, { level: 6 }).length,
    };
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  console.log(JSON.stringify(bundleSizes(), null, 2));
}
