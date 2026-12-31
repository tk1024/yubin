// 辞書生成後、初回のみ pnpm --dir playground exec playwright install chromium を実行。
// pnpm test:playground で本番と同じビルドをChromiumで確認する。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";
import { getAddress } from "yubin";
import { getAddress as getLiteAddress } from "yubin/lite";
import { resolvePostalCode } from "yubin/reverse";
import { suggest } from "yubin/suggest";

let server;
let browser;

before(async () => {
  server = await preview({
    base: "/yubin/",
    preview: { host: "127.0.0.1", port: 0 },
  });
  browser = await chromium.launch();
});
after(async () => {
  await Promise.all([browser?.close(), server?.close()]);
});

async function open(t, hash = "", scripts) {
  const page = await browser.newPage();
  const errors = [];
  const url = server.resolvedUrls.local[0];
  page.setDefaultTimeout(5000);
  page.on("request", (request) => {
    if (
      !request.url().startsWith(url) ||
      request.method() !== "GET" ||
      request.url().includes("?")
    )
      errors.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  if (scripts) {
    page.on("response", (response) => {
      if (response.url().endsWith(".js")) scripts.push(response);
    });
  }
  await page.goto(url + hash);
  return page;
}

async function checkResult(page, code, value) {
  await page.locator("#snippet").filter({ hasText: code }).waitFor();
  await page.locator("#json").filter({ hasText: "{" }).waitFor();
  assert.deepEqual(
    JSON.parse(await page.locator("#json").textContent()),
    value,
  );
}

function checkPage(page, input, offset = 0) {
  return checkResult(
    page,
    `suggest("${input}", { limit: 10, offset: ${offset},`,
    suggest(input, { limit: 10, offset }),
  );
}

// Vite が埋め込む辞書の先頭バイトを照合し、共有チャンクへの混入も検出する。
const dictionaries = ["address", "chunks", "kana", "offices", "reverse"];
for (const [hash, code, value, expected] of [
  ["#postal", '"yubin"', getAddress("150-0001"), ["chunks", "kana", "offices"]],
  ["#lite", '"yubin/lite"', getLiteAddress("150-0001"), ["chunks", "offices"]],
  [
    "#reverse",
    '"yubin/reverse"',
    resolvePostalCode("大阪市北区梅田"),
    ["address", "offices", "reverse"],
  ],
  [
    "#suggest",
    '"yubin/suggest"',
    suggest("中央区", { limit: 10 }),
    ["address"],
  ],
]) {
  test(`${hash} で開くと必要な辞書だけを読み込む`, async (t) => {
    const scripts = [];
    const page = await open(t, hash, scripts);
    await checkResult(page, code, value);
    const sources = await Promise.all(scripts.map((res) => res.text()));
    const loaded = dictionaries.filter((name) => {
      const bytes = readFileSync(
        new URL(`../dist/data/${name}.bin`, import.meta.url),
      );
      const prefix = bytes.subarray(0, 96).toString("base64");
      return sources.some((source) => source.includes(prefix));
    });
    assert.deepEqual(loaded, expected);
  });
}

test("ハッシュ変更時は軽量版の指定を反映する", async (t) => {
  const page = await open(t, "#suggest");
  await checkPage(page, "中央区");
  await page.evaluate(() => {
    location.hash = "lite";
  });
  await checkResult(page, '"yubin/lite"', getLiteAddress("150-0001"));
  assert.equal(await page.locator("#lite").isChecked(), true);
});

test("IME変換中は結果、コード、JSONのコピーをまとめて止める", async (t) => {
  const page = await open(t);
  await checkResult(page, '"yubin"', getAddress("150-0001"));
  const input = page.locator("#query");
  await input.dispatchEvent("compositionstart");
  await page.clock.install();
  await input.evaluate((el) =>
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    ),
  );
  await page.clock.runFor(500);
  const buttons = page.locator("#output button, [data-copy]");
  assert.equal(await buttons.count(), 3);
  for (const button of await buttons.all())
    assert.equal(await button.isDisabled(), true);
  await input.dispatchEvent("compositionend");
  await page.locator('[data-copy="json"]:enabled').waitFor();
  for (const button of await buttons.all())
    assert.equal(await button.isEnabled(), true);
});

test("通常版・軽量版・逆引き・サジェストでコードと結果が一致し、モード切り替えで先頭に戻る", async (t) => {
  const page = await open(t);
  await checkResult(page, '"yubin"', getAddress("150-0001"));
  const loaded = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((r) => r.name)
        .join(" "),
    );
  assert.doesNotMatch(await loaded(), /\/(reverse|suggest)-/);
  await page.locator("#lite").check();
  await checkResult(page, '"yubin/lite"', getLiteAddress("150-0001"));
  await page.locator('[data-mode="reverse"]').click();
  await checkResult(
    page,
    'resolvePostalCode("大阪市北区梅田")',
    resolvePostalCode("大阪市北区梅田"),
  );
  assert.doesNotMatch(await loaded(), /\/suggest-/);
  await page.locator('[data-mode="suggest"]').click();
  await checkPage(page, "中央区");
  assert.match(await loaded(), /\/suggest-/);
  await page.getByText("次へ").click();
  await checkPage(page, "中央区", 10);
  await page.getByText("前へ").click();
  await checkPage(page, "中央区");
  await page.getByText("次へ").click();
  await checkPage(page, "中央区", 10);
  await page.locator('[data-mode="postal"]').click();
  await page.locator('[data-mode="suggest"]').click();
  await checkPage(page, "中央区");
});

// input と click を同じタスク内で発火し、再検索を待たずに旧ボタンを押す。
async function editAndClick(page, selector, composing = false) {
  const disabled = await page.evaluate(
    ({ selector, composing }) => {
      const button = document.querySelector(selector);
      const input = document.querySelector("#query");
      for (const value of ["中央区日", "中央区日本橋本"]) {
        input.value = value;
        input.dispatchEvent(
          new InputEvent("input", { bubbles: true, isComposing: composing }),
        );
      }
      button.click();
      return button.disabled;
    },
    { selector, composing },
  );
  assert.equal(disabled, true);
}

for (const action of ["次へ", "前へ", "候補"]) {
  test(`連続入力中は前の「${action}」を操作できず、新しい候補の先頭を表示する`, async (t) => {
    const page = await open(t, "#suggest");
    await checkPage(page, "中央区");
    if (action === "前へ") {
      await page.getByText("次へ").click();
      await checkPage(page, "中央区", 10);
    }
    const selector = {
      次へ: ".page button:last-child",
      前へ: ".page button:first-child",
      候補: ".choice",
    }[action];
    await editAndClick(page, selector);
    await checkPage(page, "中央区日本橋本");
    assert.equal(await page.locator("#query").inputValue(), "中央区日本橋本");
  });
}

test("IME変換中は前の結果を保ち、確定後に検索する", async (t) => {
  const page = await open(t, "#suggest");
  await checkPage(page, "中央区");
  await page.clock.install();
  const input = page.locator("#query");
  await input.dispatchEvent("compositionstart");
  await editAndClick(page, ".choice", true);
  await page.clock.runFor(500);
  await checkResult(
    page,
    'suggest("中央区"',
    suggest("中央区", { limit: 10, offset: 0 }),
  );
  await input.dispatchEvent("compositionend");
  await checkPage(page, "中央区日本橋本");
});

// 逆引きのチャンクを保留し、入力やモードが変わった後に成功・失敗を返す。
async function pendingReverse(t) {
  const page = await open(t);
  await checkResult(page, '"yubin"', getAddress("150-0001"));
  const { promise, resolve } = Promise.withResolvers();
  await page.route("**/reverse-*.js", (route) => resolve(route), { times: 1 });
  await page.locator('[data-mode="reverse"]').click();
  return { page, route: await promise };
}

// ページ全体の通信状況に依存せず、保留したリクエストの完了と描画を待つ。
async function finishReverse(page, route, success) {
  const request = route.request();
  if (success) await route.continue();
  else await route.abort();
  const response = await request.response();
  if (success) {
    assert.ok(response?.ok());
    await response.finished();
  } else {
    assert.equal(response, null);
  }
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

test("辞書を読み込めなかった場合は失敗を表示して前のJSONを消す", async (t) => {
  const { page, route } = await pendingReverse(t);
  await route.abort();
  await page
    .locator("#output")
    .getByText(/辞書を読み込めません/)
    .waitFor();
  assert.equal(await page.locator("#json").textContent(), "");
});

for (const success of [true, false]) {
  test(`順引きへ切り替えた後は逆引き辞書の読み込み${success ? "成功" : "失敗"}を無視する`, async (t) => {
    const { page, route } = await pendingReverse(t);
    await page.locator('[data-mode="postal"]').click();
    await checkResult(page, '"yubin"', getAddress("150-0001"));
    await finishReverse(page, route, success);
    assert.match(await page.locator("#output").textContent(), /神宮前/);
    await checkResult(page, '"yubin"', getAddress("150-0001"));
  });
}

test("辞書を読み込んでいる間に入力を始めると古い結果を表示しない", async (t) => {
  const { page, route } = await pendingReverse(t);
  await page.locator("#query").evaluate((input) => {
    input.value = "日本";
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true }),
    );
  });
  await finishReverse(page, route, true);
  assert.equal(await page.locator("#json").textContent(), "");
});

test("幅320pxでもヘッダーから日英の各ページに移動でき、現在地が分かる", async (t) => {
  const page = await open(t);
  await page.setViewportSize({ width: 320, height: 640 });
  const nav = page.locator("header nav");
  const link = (name) => nav.getByRole("link", { name, exact: true });
  for (const [label, path, current] of [
    ["ドキュメント", "docs/", "ドキュメント"],
    ["English", "docs/en/", "Documentation"],
    ["How it works", "how-it-works/en/", "How it works"],
    ["日本語", "how-it-works/", "検索の仕組み"],
    ["Playground", "", "Playground"],
  ]) {
    await link(label).click();
    assert.equal(new URL(page.url()).pathname, `/yubin/${path}`);
    assert.equal(await link(current).getAttribute("aria-current"), "page");
    assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
    assert.equal(
      await link("GitHub").getAttribute("href"),
      "https://github.com/tk1024/yubin",
    );
    assert.equal(
      await nav.locator('a:not(:has(svg[aria-hidden="true"]))').count(),
      0,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      path,
    );
  }
});

for (const path of ["docs/", "how-it-works/"]) {
  test(`${path} で言語を切り替えても目次で選んだ節を開く`, async (t) => {
    const page = await open(t, path);
    const section = page.locator("aside details a").last();
    const hash = await section.getAttribute("href");
    await section.click();
    await page.locator(`#language[href$="${hash}"]`).click();
    assert.equal(
      page.url(),
      `${server.resolvedUrls.local[0]}${path}en/${hash}`,
    );
    assert.equal(await page.locator("article section:target").count(), 1);
  });
}

test("検索の仕組みで入力を切り替えると、逆引きと同じ候補に絞られる", async (t) => {
  const page = await open(t, "how-it-works/");
  for (const input of ["日本橋", "中央区日本橋", "東京都中央区日本橋"]) {
    await page.getByRole("radio", { name: input, exact: true }).check();
    const { candidates, status } = resolvePostalCode(input);
    const matches = page.locator(".matches:visible");
    assert.equal(await matches.locator(".row code").textContent(), status);
    assert.deepEqual(
      await matches.locator("li span, li code").allTextContents(),
      candidates.flatMap(({ address, postalCode }) => [address, postalCode]),
    );
  }
  await page.getByRole("link", { name: "resolvePostalCode" }).click();
  assert.equal(page.url(), `${server.resolvedUrls.local[0]}docs/#resolve`);
});
