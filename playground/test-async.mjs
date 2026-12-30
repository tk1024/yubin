import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { build, preview } from "vite";
import * as postal from "yubin";
import * as lite from "yubin/lite";
import * as reverse from "yubin/reverse";
import * as suggest from "yubin/suggest";

const sync = { postal, lite, suggest, reverse };
const outDir = mkdtempSync(join(tmpdir(), "yubin-async-"));
let server;
let browser;

before(async () => {
  // 実際の公開パスを使う。テスト用のページや Worker は Pages の配信物に含めない。
  const config = {
    root: import.meta.dirname,
    configFile: false,
    publicDir: false,
    base: "/yubin/",
    build: { outDir, emptyOutDir: false },
  };
  await build({
    ...config,
    plugins: [
      {
        name: "async-test",
        transformIndexHtml: {
          order: "pre",
          handler: () => `<script type="module">
            import * as postal from "yubin/async";
            import * as lite from "yubin/async/lite";
            import * as suggest from "yubin/async/suggest";
            import * as reverse from "yubin/async/reverse";
            window.yubin = { postal, lite, suggest, reverse };
          </script>`,
        },
      },
    ],
  });
  server = await preview({
    ...config,
    preview: { host: "127.0.0.1", port: 0 },
  });
  browser = await chromium.launch();
});

after(async () => {
  await Promise.all([browser?.close(), server?.close()]);
  rmSync(outDir, { recursive: true, force: true });
});

const prefixes = ["address", "chunks", "kana", "offices", "reverse"].map(
  (name) => {
    const bytes = readFileSync(
      new URL(`../dist/data/${name}.bin`, import.meta.url),
    );
    return [name, bytes.subarray(0, 96).toString("base64")];
  },
);

for (const [mode, queries, dictionaries] of [
  [
    "postal",
    [
      ["getAddress", "〒１５０-０００１"],
      ["getAddress", "0608611"],
    ],
    ["chunks", "kana", "offices"],
  ],
  [
    "lite",
    [
      ["getAddress", "0608611"],
      ["getAddress", "0000000"],
    ],
    ["chunks", "offices"],
  ],
  [
    "suggest",
    [
      ["suggest", "中央区", { limit: 5, offset: 10 }],
      ["suggest", "晴海"],
    ],
    ["address"],
  ],
  [
    "reverse",
    [
      ["resolvePostalCode", "本町"],
      [
        "getPostalCode",
        "札幌市中央区北1条西2丁目",
        { companyName: "札幌市役所" },
      ],
    ],
    ["address", "offices", "reverse"],
  ],
]) {
  test(`${mode} は必要な辞書だけを読み、同じ Worker で同期版と同じ結果を返す`, async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    let starts = 0;
    const scripts = [];
    page.on("worker", () => {
      starts++;
    });
    page.on("response", (response) => {
      if (/\.m?js$/.test(response.url())) scripts.push(response);
    });
    await page.goto(server.resolvedUrls.local[0]);
    assert.equal(starts, 0);
    const loaded = async () => {
      const sources = await Promise.all(scripts.map((script) => script.text()));
      return prefixes
        .filter(([, prefix]) => sources.some((s) => s.includes(prefix)))
        .map(([name]) => name);
    };
    assert.deepEqual(await loaded(), []);
    await page.evaluate((name) => window.yubin[name].preload(), mode);
    assert.equal(starts, 1);
    assert.deepEqual(await loaded(), dictionaries);
    await page.context().setOffline(true);
    const actual = await page.evaluate(
      ([name, requests]) =>
        Promise.all(
          requests.map(([fn, ...args]) => window.yubin[name][fn](...args)),
        ),
      [mode, queries],
    );
    assert.deepEqual(
      actual,
      queries.map(([fn, ...args]) => sync[mode][fn](...args)),
    );
    assert.equal(starts, 1);
  });
}

test("Worker スクリプトの取得に失敗した後、次の検索で再試行する", async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0]);
  await page.context().route("**/*.js", (route) => route.abort(), { times: 1 });
  await assert.rejects(page.evaluate(() => window.yubin.postal.preload()));
  assert.deepEqual(
    await page.evaluate(() => window.yubin.postal.getAddress("1500001")),
    postal.getAddress("1500001"),
  );
});

test("サジェストの中断と入力エラーの後も検索でき、終了後は Worker を作り直す", async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0]);
  const results = await page.evaluate(async () => {
    const { suggest } = window.yubin.suggest;
    const controller = new AbortController();
    const old = suggest("大", { signal: controller.signal });
    controller.abort();
    return Promise.all([
      old.catch((e) => e.name),
      suggest("中央区", { limit: 0 }).catch((e) => e.name),
      suggest("中央区晴"),
    ]);
  });
  assert.deepEqual(results, [
    "AbortError",
    "RangeError",
    suggest.suggest("中央区晴"),
  ]);
  const [, result] = await Promise.all([
    page.workers()[0].waitForEvent("close", { timeout: 5000 }),
    page.evaluate(() => {
      window.yubin.suggest.terminate();
      return window.yubin.suggest.suggest("日本橋");
    }),
  ]);
  assert.deepEqual(result, suggest.suggest("日本橋"));
  assert.equal(page.workers().length, 1);
});
