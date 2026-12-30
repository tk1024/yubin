import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReleaseAge } from "./check-release-age.mjs";

const now = Date.parse("2026-01-04T00:00:00.000Z");
const mature = "2026-01-01T00:00:00.000Z";
const recent = "2026-01-01T00:00:00.001Z";

test("公開から72時間ちょうどは通し、1ミリ秒でも足りない版は拒否する", async () => {
  const request = async () =>
    Response.json({ name: "pkg", time: { "1.0.0": mature, "1.0.1": recent } });
  await checkReleaseAge(["pkg@1.0.0"], now, request);
  await assert.rejects(
    checkReleaseAge(["pkg@1.0.0", "pkg@1.0.1"], now, request),
    /pkg@1\.0\.1: 72h cooldown ends at 2026-01-04T00:00:00\.001Z/,
  );
});

test("スコープ付きの同一パッケージは全バージョンを1回の通信で確認する", async () => {
  let calls = 0;
  await checkReleaseAge(
    ["@scope/pkg@1.0.0", "@scope/pkg@2.0.0-beta.1"],
    now,
    async (url, options) => {
      calls++;
      assert.equal(url, "https://registry.npmjs.org/@scope%2fpkg");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json({
        name: "@scope/pkg",
        time: { "1.0.0": mature, "2.0.0-beta.1": mature },
      });
    },
  );
  assert.equal(calls, 1);
});

test("追加なし、不正な入力、URL参照では通信しない", async () => {
  const request = () => assert.fail("Unexpected network request");
  await checkReleaseAge([], now, request);
  for (const input of [
    null,
    [null],
    ["pkg@latest"],
    ["https://example.com@1.0.0"],
    ["pkg@1.0.0", "@scope/../pkg@1.0.0"],
  ]) {
    await assert.rejects(checkReleaseAge(input, now, request), /Expected/);
  }
});

test("通信失敗や不正なメタデータを待機済みとして扱わない", async () => {
  for (const request of [
    async () => {
      throw new Error("timeout");
    },
    async () => new Response(null, { status: 429 }),
    async () => new Response("not JSON"),
    async () => Response.json({ name: "other", time: { "1.0.0": mature } }),
    ...[null, "2025", "invalid", "2025-02-30T00:00:00.000Z", undefined].map(
      (value) => async () =>
        Response.json({ name: "pkg", time: { "1.0.0": value } }),
    ),
  ]) {
    await assert.rejects(checkReleaseAge(["pkg@1.0.0"], now, request));
  }
});

test("接続が切れたら再取得し、復旧後も公開日時を検証する", async () => {
  let calls = 0;
  const request = async () => {
    if (++calls === 1) throw new TypeError("fetch failed");
    return Response.json({ name: "pkg", time: { "1.0.0": recent } });
  };
  await assert.rejects(checkReleaseAge(["pkg@1.0.0"], now, request), /72h/);
  assert.equal(calls, 2);
});

test("通信が復旧しないときは3回で停止する", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    throw new TypeError("fetch failed");
  };
  await assert.rejects(
    checkReleaseAge(["pkg@1.0.0"], now, request),
    /pkg: npm request failed/,
  );
  assert.equal(calls, 3);
});
