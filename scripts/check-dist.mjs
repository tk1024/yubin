// ソーステストでは通らない配布後の imports と辞書の参照を両形式で確認する。
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
for (const load of [require, (path) => import(path)]) {
  const { getAddress } = await load("yubin");
  const { suggest } = await load("yubin/suggest");
  const { getPostalCode } = await load("yubin/reverse");
  assert.equal(getAddress("1500001").town, "神宮前");
  assert.equal(suggest("中央区晴").items[0].address, "東京都中央区晴海");
  assert.equal(getPostalCode("中央区晴海"), "1040053");
  assert.equal(getPostalCode("仙台市青葉区中央アエル2F"), "9806102");
  assert.equal(
    getPostalCode("札幌市中央区北1条西2丁目", { companyName: "札幌市役所" }),
    "0608611",
  );
}
