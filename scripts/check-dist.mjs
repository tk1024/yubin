// ソーステストでは通らない配布後の imports と辞書の参照を両形式で確認する。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
// Node では両形式が同じ辞書ローダーを使う。形式ごとに住所辞書の初期化を数える。
const loadChunks = mock.method(require("#dict/chunks"), "load");
for (const load of [require, (path) => import(path)]) {
  loadChunks.mock.resetCalls();
  const { getAddress } = await load("yubin");
  const { getAddress: getLiteAddress } = await load("yubin/lite");
  const { suggest } = await load("yubin/suggest");
  const { getPostalCode, resolvePostalCode } = await load("yubin/reverse");
  const { normalizeAddressInput, normalizePostalCode } =
    await load("yubin/normalize");
  assert.equal(normalizePostalCode("〒１５０-０００１"), "1500001");
  assert.equal(normalizeAddressInput(" 神宮前１－２ "), "神宮前1-2");
  assert.equal(resolvePostalCode("中央区晴海").postalCode, "1040053");
  const { prefectureKana, cityKana, townKana, ...standard } =
    getAddress("1500001");
  assert.equal(standard.town, "神宮前");
  assert.equal(prefectureKana, "トウキョウト");
  assert.equal(cityKana, "シブヤク");
  assert.equal(townKana, "ジングウマエ");
  assert.deepEqual(getLiteAddress("〒１５０-０００１"), standard);
  const liteOffice = getLiteAddress("060-8611");
  const { companyNameKana, ...office } = getAddress("0608611");
  assert.equal(office.companyName, "札幌市役所");
  assert.ok(companyNameKana);
  assert.deepEqual(liteOffice, office);
  assert.equal(
    loadChunks.mock.callCount(),
    1,
    "通常版と軽量版で住所辞書を共有する",
  );
  assert.equal(getLiteAddress("0000000"), null);
  assert.equal(suggest("中央区晴").items[0].address, "東京都中央区晴海");
  assert.equal(getPostalCode("中央区晴海"), "1040053");
  assert.equal(getPostalCode("仙台市青葉区中央アエル2F"), "9806102");
  assert.equal(
    getPostalCode("札幌市中央区北1条西2丁目", { companyName: "札幌市役所" }),
    "0608611",
  );
}
loadChunks.mock.restore();

// 辞書と復元器は必要な入口にだけ含め、併用時には同じものを共有する。
const entries = {
  yubin: ["chunks", "kana", "offices"],
  "yubin/lite": ["chunks", "offices"],
  "yubin/normalize": [],
  "yubin/suggest": ["address"],
  "yubin/reverse": ["address", "offices", "reverse"],
};
function checkDictionaries(names, expected) {
  const { metafile } = buildSync({
    stdin: {
      contents: names
        .map(
          (name, i) =>
            `import * as api${i} from ${JSON.stringify(name)}; Object.assign(globalThis, api${i});`,
        )
        .join("\n"),
      resolveDir: process.cwd(),
    },
    platform: "browser",
    bundle: true,
    write: false,
    metafile: true,
    logOverride: { "ignored-bare-import": "silent" },
  });
  const inputs = Object.keys(Object.values(metafile.outputs)[0].inputs);
  const files = inputs.flatMap(
    (path) => path.match(/\/(\w+)\.bin\b/)?.[1] ?? [],
  );
  assert.deepEqual(files.sort(), expected);
  assert.equal(
    inputs.filter((p) => p.endsWith("/kotopack.mjs")).length,
    Number(expected.length > 0),
  );
}
for (const [name, expected] of Object.entries(entries))
  checkDictionaries([name], expected);
checkDictionaries(
  Object.keys(entries),
  [...new Set(Object.values(entries).flat())].sort(),
);

// esbuild は new URL() の参照先をたどらない。公開前に各入口からの
// 相対 URL を確認し、Worker 自体もブラウザ向けにビルドして辞書を照合する。
const asyncDir = new URL("../dist/async/", import.meta.url);
assert.deepEqual(
  readdirSync(asyncDir).filter((name) => /\.(cjs|cts)$/.test(name)),
  [],
  "非同期版には CommonJS のコードや型宣言を出力しない",
);
for (const [name, expected] of Object.entries(entries)) {
  if (name === "yubin/normalize") continue;
  const suffix = name.slice("yubin".length);
  const entry = new URL(import.meta.resolve(`yubin/async${suffix}`));
  const worker = `${name.replace("/", "-")}.worker.mjs`;
  assert.ok(
    readFileSync(entry, "utf8").includes(
      `new URL("./${worker}", import.meta.url)`,
    ),
    `Missing Worker URL for ${entry.href}`,
  );
  checkDictionaries([fileURLToPath(new URL(worker, entry))], expected);
}
