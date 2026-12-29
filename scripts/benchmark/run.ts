import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { suggestCases } from "../../src/__tests__/fixtures/address-search";
import { frontCoded } from "../../src/address/front-coded";
import { corpus, type Payload } from "../address-corpus";
import { suggest } from "./corpus";
import { doubleArray } from "./double-array";
import { sorted } from "./sorted";
import { trie } from "./trie";
import type { Index, Search } from "./types";

const methods: Record<string, Index> = {
  sorted,
  frontCoded,
  trie,
  doubleArray,
};
function verify(search: Search, keys: string[], payload: Payload) {
  for (const [i, key] of keys.entries()) {
    const [start, end, exact] = search(key);
    if (
      !exact ||
      start !== i ||
      end <= i ||
      end > keys.length ||
      !keys[end - 1].startsWith(key) ||
      keys[end]?.startsWith(key)
    )
      throw new Error(key);
  }
  for (const { input, exact, prefix } of suggestCases) {
    const hits = [...suggest(search, payload, input, Infinity)];
    assert.deepEqual(
      hits
        .filter(([, e]) => e)
        .map(([a]) => a)
        .sort(),
      [...exact].sort(),
    );
    assert.deepEqual(
      hits
        .filter(([, e]) => !e)
        .map(([a]) => a)
        .sort(),
      [...prefix].sort(),
    );
  }
}

function queries(keys: string[]) {
  const result = [
    "中央区",
    "晴海",
    "中央区晴",
    "勝どき",
    "東京都",
    "大",
    "該当なし",
  ];
  for (let i = 0; i < 2000; i++) {
    const key = Array.from(keys[Math.floor((i * keys.length) / 2000)]);
    result.push(
      key.join(""),
      key.slice(0, 1 + (i % key.length)).join(""),
      key[0],
      `${key.join("")}不存在`,
    );
  }
  return result;
}

async function memory() {
  await new Promise<void>((resolve) => setImmediate(resolve));
  global.gc?.();
  await new Promise<void>((resolve) => setImmediate(resolve));
  global.gc?.();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
}

// 計測は新規プロセス。gzipデータのファイル読み込みは時間・保持量に含めない。
async function measure(dir: string, name: string) {
  const input: string[] = JSON.parse(
    readFileSync(join(dir, "queries"), "utf8"),
  );
  const index = readFileSync(join(dir, name));
  const labels = readFileSync(join(dir, "labels"));
  const common = readFileSync(join(dir, "common"));
  const before = await memory();
  const t = performance.now();
  const search = methods[name].decode(gunzipSync(index));
  const indexMs = performance.now() - t;
  const after = await memory();
  const t2 = performance.now();
  const bytes = gunzipSync(common);
  const payload: Payload = {
    addresses: JSON.parse(gunzipSync(labels).toString()),
    postings: new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4),
  };
  const { postings } = payload;
  for (let i = 1; i < postings[0]; i++) postings[i] += postings[i - 1];
  const commonMs = performance.now() - t2;
  const total = await memory();
  // 圧縮済みの入力がGCで解放されると、差分からその容量まで引かれてしまう。
  assert.ok(index.length && common.length && labels.length);
  let hits = 0;
  for (const q of input) suggest(search, payload, q);
  const times = input
    .map((q) => {
      const t = performance.now();
      hits += suggest(search, payload, q).size;
      return (performance.now() - t) * 1000;
    })
    .sort((a, b) => a - b);
  for (const { input, exact, prefix } of suggestCases) {
    const items = [...suggest(search, payload, input).keys()];
    assert.deepEqual(items.slice(0, exact.length).sort(), [...exact].sort());
    assert.deepEqual(items.slice(exact.length).sort(), [...prefix].sort());
  }
  console.log(
    JSON.stringify({
      initMs: indexMs + commonMs,
      indexMs,
      commonMs,
      indexMiB: (after - before) / 2 ** 20,
      totalMiB: (total - before) / 2 ** 20,
      p50us: times[Math.floor(times.length * 0.5)],
      p95us: times[Math.floor(times.length * 0.95)],
      hits,
    }),
  );
}

async function run(dir: string) {
  const { towns, keys, payload } = await corpus(
    join(__dirname, "../../raw/addresses.jsonl"),
  );
  const labels = gzipSync(JSON.stringify(payload.addresses));
  writeFileSync(join(dir, "labels"), labels);
  // 連続する開始位置は差分（各キーに対応する件数）で保存する。
  const packed = payload.postings.slice();
  for (let i = packed[0] - 1; i > 0; i--) packed[i] -= packed[i - 1];
  const common = gzipSync(new Uint8Array(packed.buffer));
  const commonSize = common.length + labels.length;
  writeFileSync(join(dir, "common"), common);
  const input = queries(keys);
  writeFileSync(join(dir, "queries"), JSON.stringify(input));
  console.log({
    towns,
    addresses: payload.addresses.length,
    keys: keys.length,
    queries: input.length,
    commonGzip: commonSize,
  });
  const reference = sorted.decode(sorted.encode(keys));
  for (const [name, method] of Object.entries(methods)) {
    const raw = method.encode(keys);
    const gz = gzipSync(raw);
    const search = method.decode(gunzipSync(gz));
    verify(search, keys, payload);
    for (const q of input) assert.deepEqual(search(q), reference(q), q);
    writeFileSync(join(dir, name), gz);
    console.log({
      name,
      bytes: raw.length,
      gzip: gz.length,
      totalGzip: gz.length + commonSize,
    });
  }
  const results: Record<string, Record<string, number>[]> = {};
  for (let i = 0; i < 3; i++) {
    for (const name of Object.keys(methods)) {
      const output = execFileSync(
        process.execPath,
        ["--expose-gc", "--import", "tsx", __filename, dir, name],
        { encoding: "utf8" },
      );
      results[name] ??= [];
      results[name].push(JSON.parse(output));
    }
  }
  assert.equal(
    new Set(
      Object.values(results)
        .flat()
        .map((r) => r.hits),
    ).size,
    1,
  );
  const medians = Object.entries(results).map(([name, runs]) => {
    const row: Record<string, number> = {};
    for (const key of Object.keys(runs[0])) {
      const values = runs.map((run) => run[key]).sort((a, b) => a - b);
      row[key] = Number(values[1].toFixed(2));
    }
    return { name, ...row };
  });
  console.table(medians);
}

if (process.argv[2]) measure(process.argv[2], process.argv[3]);
else {
  const dir = mkdtempSync(join(tmpdir(), "yubin-bench-"));
  run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}
