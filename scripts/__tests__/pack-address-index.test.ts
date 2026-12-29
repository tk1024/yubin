import { expect, it } from "vitest";
import { decodeAddressIndex } from "../../src/address/compact";
import { buildCorpus } from "../address-corpus";
import { packAddressIndex } from "../pack-address-index";

const base = { prefecture: "東京都", county: "", city: "中央区", ward: "" };

it("共通の上位サロゲートを持つ町名と数字表記を候補順のまま保存する", async () => {
  const data = await buildCorpus(
    ["𠮷１－２", "𠮶１－２", "𠮷1-2"].map((town) => ({ ...base, town })),
  );
  const bytes = packAddressIndex(data);
  const index = decodeAddressIndex(bytes);
  expect(index.addresses.slice(2)).toEqual([
    "東京都中央区𠮷１－２",
    "東京都中央区𠮶１－２",
    "東京都中央区𠮷1-2",
  ]);
  const [i, end, exact] = index.search("𠮷1-2");
  expect([end, exact]).toEqual([i + 1, true]);
  expect(index.postings[i + 1] - index.postings[i]).toBe(2);
  expect(packAddressIndex(data)).toEqual(bytes);
});

it("正負の大きな住所ID差分を復元する", async () => {
  const data = await buildCorpus(
    Array.from({ length: 8300 }, (_, i) => ({
      ...base,
      town: String(i % 2 ? 8300 - i : i).padStart(4, "0"),
    })),
  );
  const index = decodeAddressIndex(packAddressIndex(data));
  expect(index.postings).toEqual(data.payload.postings);
});

it("住所から復元できないキーを配布前に検出する", async () => {
  const data = await buildCorpus([{ ...base, town: "晴海" }]);
  data.keys[0] = "異なるキー";
  expect(() => packAddressIndex(data)).toThrow();
});
