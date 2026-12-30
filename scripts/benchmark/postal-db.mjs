// node scripts/benchmark/postal-db.mjs 30 path/to/old/dist dist
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cases = {
  forward: {
    entry: "index",
    query: (api) => api.getAddress("1040053"),
    check: (x) => x.postalCode === "1040053" && x.town.startsWith("晴海"),
  },
  forwardOffice: {
    entry: "index",
    query: (api) => api.getAddress("0608611"),
    check: (x) => x.postalCode === "0608611" && x.companyName === "札幌市役所",
  },
  suggest: {
    entry: "suggest",
    query: (api) => api.suggest("晴海"),
    check: (x) => x.items.some((item) => item.address === "東京都中央区晴海"),
  },
  suggestWide: {
    entry: "suggest",
    query: (api) => api.suggest("大", { limit: 20 }),
    check: (x) => x.items.length === 20 && x.hasMore,
    repeat: 100,
  },
  reverseWide: {
    entry: "reverse",
    query: (api) => api.resolvePostalCode("本町"),
    check: (x) => x.candidates.length > 1,
    repeat: 100,
  },
  reverse: {
    entry: "reverse",
    query: (api) => api.getPostalCode("中央区晴海"),
    check: (x) => x === "1040053",
  },
  reverseOffice: {
    entry: "reverse",
    query: (api) =>
      api.resolvePostalCode("札幌市中央区北1条西2丁目", {
        companyName: "札幌市役所",
      }),
    check: (x) => x.status === "unique" && x.postalCode === "0608611",
  },
};

function retainedBytes() {
  global.gc();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
}

async function measure(
  dir,
  { entry, query, check, repeat = entry === "index" ? 10000 : 1000 },
) {
  const url = pathToFileURL(resolve(dir, `${entry}.mjs`)).href;
  const before = retainedBytes();
  const start = performance.now();
  const api = await import(url);
  const first = query(api);
  const coldMs = performance.now() - start;
  const retained = retainedBytes() - before;
  assert.ok(check(first));
  for (let i = 0; i < Math.min(500, repeat / 2); i++) query(api);
  let last;
  const warm = performance.now();
  for (let i = 0; i < repeat; i++) last = query(api);
  const warmUs = ((performance.now() - warm) * 1000) / repeat;
  assert.deepEqual(last, first);
  return { coldMs, warmUs, retainedBytes: retained };
}

function stats(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return {
    median: (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2,
    p95: values[Math.ceil(n * 0.95) - 1],
  };
}

const [arg, ...dirs] = process.argv.slice(2);
if (arg === "--child") {
  console.log(JSON.stringify(await measure(dirs[0], cases[dirs[1]])));
} else {
  const trials = Number(arg);
  assert.ok(
    Number.isSafeInteger(trials) && trials > 0 && dirs.length > 0,
    "Usage: node scripts/benchmark/postal-db.mjs <trials> <dist> [other-dist]",
  );
  const runs = dirs.map((dir) => ({ dir, results: {} }));
  const reversed = [...runs].reverse();
  for (const name of Object.keys(cases)) {
    // 項目・試行ごとにプロセスを分け、先に実行するビルドを交互に替える。
    const samples = new Map(runs.map((run) => [run, []]));
    for (let i = 0; i < trials; i++) {
      for (const run of i % 2 ? reversed : runs) {
        const json = execFileSync(
          process.execPath,
          [
            "--expose-gc",
            fileURLToPath(import.meta.url),
            "--child",
            run.dir,
            name,
          ],
          { encoding: "utf8" },
        );
        samples.get(run).push(JSON.parse(json));
      }
    }
    for (const [run, rows] of samples) {
      run.results[name] = Object.fromEntries(
        Object.keys(rows[0]).map((key) => [
          key,
          stats(rows.map((row) => row[key])),
        ]),
      );
    }
  }
  console.log(JSON.stringify({ node: process.version, trials, runs }, null, 2));
}
