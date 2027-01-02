import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { buildSync } from "esbuild";
import pkg from "../package.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const modules = Object.keys(pkg.exports)
  .filter((key) => !key.startsWith("./async"))
  .map((key) => pkg.name + key.slice(1));

// esbuild は new URL() をたどらないので、Worker と呼び出し側を別々に出力する。
// それぞれが別リクエストで届くため、gzip のサイズも個別に計測して合算する。
function workerSizes() {
  return Object.entries(pkg.exports)
    .filter(([key]) => key.startsWith("./async"))
    .map(([key, entry]) => {
      const suffix = key.slice("./async".length).replace("/", "-");
      const workerFile = `yubin${suffix}.worker.mjs`;
      const { outputFiles } = buildSync({
        absWorkingDir: root,
        entryPoints: [entry.import.default, `dist/async/${workerFile}`],
        outdir: "dist",
        outExtension: { ".js": ".mjs" },
        format: "esm",
        bundle: true,
        platform: "browser",
        minify: true,
        target: "es2020",
        write: false,
      });
      const [client, worker] = outputFiles;
      if (!client.text.includes(workerFile))
        throw new Error(`Missing Worker URL for ${key}`);
      const [clientGzip, workerGzip] = outputFiles.map(
        ({ contents }) => gzipSync(contents, { level: 6 }).length,
      );
      return {
        name: pkg.name + key.slice(1),
        bytes: client.contents.length + worker.contents.length,
        gzip: clientGzip + workerGzip,
        clientGzip,
        workerGzip,
      };
    });
}

export function bundleSizes() {
  const sync = [...modules, "all"].map((name) => {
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
  return [...sync, ...workerSizes()];
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  console.log(JSON.stringify(bundleSizes(), null, 2));
}
