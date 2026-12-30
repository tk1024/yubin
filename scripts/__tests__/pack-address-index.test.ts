import { expect, it, vi } from "vitest";
import { decodeAddressIndex } from "../../src/address/compact";
import { parseAddress } from "../../src/address/parse";
import { createAddressSearch } from "../../src/address/search";
import { buildCorpus } from "../address-corpus";
import { packAddressIndex } from "../pack-address-index";

const base = { prefecture: "東京都", county: "", city: "中央区", ward: "" };

it("共通の上位サロゲートを持つ町名と数字表記を候補順のまま保存する", async () => {
  const data = await buildCorpus(
    ["𠮷１－２", "𠮶１－２", "𠮷1-2"].map((town) => ({ ...base, town })),
  );
  const bytes = packAddressIndex(data);
  const index = decodeAddressIndex(bytes);
  expect([2, 3, 4].map(index.addressAt)).toEqual([
    "東京都中央区𠮷１－２",
    "東京都中央区𠮶１－２",
    "東京都中央区𠮷1-2",
  ]);
  const [i, end, exact] = index.search("𠮷1-2");
  expect([end, exact]).toEqual([i + 1, true]);
  expect(index.postings[i + 1] - index.postings[i]).toBe(2);
  expect(packAddressIndex(data)).toEqual(bytes);
});

it("完全一致を残し、続きは直前の前方一致の範囲に絞る", async () => {
  const data = await buildCorpus(
    ["A", "AB", "ABC町", "ABD町", "B"].map((town) => ({ ...base, town })),
  );
  const index = createAddressSearch(packAddressIndex(data));
  const search = vi.spyOn(index.getDictionary(), "search");
  const parsed = parseAddress("ABC外", index);
  expect(parsed.place?.raw).toBe("AB");
  expect(parsed.rest?.raw).toBe("C外");
  expect(search.mock.calls.slice(1)).toEqual([
    ["AB", 1, 4],
    ["ABC", 2, 4],
    ["ABC外", 2, 3],
  ]);
  expect(parseAddress("ABD町", index).place?.raw).toBe("ABD町");
});

it("離れた親に戻り、登録順と辞書順の異なる町名を復元する", async () => {
  const data = await buildCorpus([
    { ...base, city: "甲市", town: "北" },
    ...Array.from({ length: 8300 }, (_, i) => ({
      ...base,
      town: String(i % 2 ? 8300 - i : i).padStart(4, "0"),
    })),
    { ...base, city: "甲市", town: "南" },
  ]);
  const index = decodeAddressIndex(packAddressIndex(data));
  expect(index.postings).toEqual(data.payload.postings);
});

it("先頭文字の検索順にかかわらず、各区間のキー位置と候補順が元の辞書に一致する", async () => {
  const data = await buildCorpus([
    { ...base, city: "大市", town: "大町北" },
    { ...base, city: "大市", town: "大町" },
    { ...base, city: "小市", town: "大町" },
    { ...base, city: "大市", town: "１－２" },
    { ...base, city: "小市", town: "1-2" },
    { ...base, city: "小市", town: "𠮷" },
  ]);
  const bytes = packAddressIndex(data);
  const { search, postings } = createAddressSearch(bytes).getDictionary();
  const { keys, payload } = data;
  expect(search("未登録")).toEqual([0, 0, false]);
  for (const q of ["𠮷", "東", "1", "大町", "小", "大"]) {
    const start = keys.findIndex((key) => key.startsWith(q));
    const stop = start + keys.filter((key) => key.startsWith(q)).length;
    expect(search(q)).toEqual([start, stop, keys[start] === q]);
    expect(postings.slice(start, stop + 1)).toEqual(
      payload.postings.slice(start, stop + 1),
    );
    expect(postings.slice(postings[start], postings[stop])).toEqual(
      payload.postings.slice(payload.postings[start], payload.postings[stop]),
    );
  }
  expect(postings).toEqual(payload.postings);
});

it("共通部分と残りの長さの組が255種類を超えても復元できる", async () => {
  const rows = ["", "町"].flatMap((suffix) =>
    Array.from({ length: 254 }, (_, i) => ({
      ...base,
      town: "東".repeat(i + 1) + suffix,
    })),
  );
  const data = await buildCorpus(rows);
  const bytes = packAddressIndex(data);
  const index = decodeAddressIndex(bytes);
  expect(index.postings).toEqual(data.payload.postings);
  expect(() => decodeAddressIndex(bytes.subarray(0, -1))).toThrow();
});

it("検索の正規化で空白を除くときも表示住所の各欄を保持する", async () => {
  const data = await buildCorpus([
    { ...base, city: " 甲市", town: " １ー２ " },
    { ...base, city: "乙市 ", town: "1-2" },
  ]);
  const result = createAddressSearch(packAddressIndex(data)).suggest("1-2");
  expect(result.items.map(({ city, town }) => [city, town])).toEqual([
    [" 甲市", " １ー２ "],
    ["乙市 ", "1-2"],
  ]);
});

it("住所から復元できないキーを配布前に検出する", async () => {
  const data = await buildCorpus([{ ...base, town: "晴海" }]);
  data.keys[0] = "異なるキー";
  expect(() => packAddressIndex(data)).toThrow();
});

it("同名町域が混在し、親付きキーの候補順が変わる場合も復元する", async () => {
  const data = await buildCorpus(
    ["甲市", "乙市", "甲市北区"].flatMap((city) =>
      ["新町", "新町北", "北", "本町"].map((town) => ({ ...base, city, town })),
    ),
  );
  const index = decodeAddressIndex(packAddressIndex(data));
  expect(index.postings).toEqual(data.payload.postings);
  expect(data.payload.addresses.map((_, id) => index.addressAt(id))).toEqual(
    data.payload.addresses,
  );
});

it("128文字以上の共通部分と128件以上の同名候補を復元する", async () => {
  const data = await buildCorpus(
    Array.from({ length: 130 }, (_, i) => ({
      ...base,
      city: "市".repeat(130) + i,
      town: "本町",
    })),
  );
  const index = decodeAddressIndex(packAddressIndex(data));
  const [start] = index.search("本町");
  expect(index.postings[start + 1] - index.postings[start]).toBe(130);
});

it("共通部分の長さが増減する住所を末尾から参照しても復元する", async () => {
  const data = await buildCorpus(
    ["東", "東京", "東京駅", "東西", "東西南北", "東西南", "西", "西北"].map(
      (town) => ({ ...base, town }),
    ),
  );
  const index = decodeAddressIndex(packAddressIndex(data));
  for (let i = data.payload.addresses.length - 1; i >= 0; i--) {
    expect(index.addressAt(i)).toBe(data.payload.addresses[i]);
  }
});

it("階層の区切りが違っても同じ表示住所は一度だけ数え、最初の候補の階層を残す", async () => {
  const data = await buildCorpus([
    { ...base, city: "甲市", ward: "北区", town: "桜町" },
    { ...base, city: "甲市北区", town: "桜町" },
  ]);
  const { suggest } = createAddressSearch(packAddressIndex(data));
  const result = suggest("桜", { limit: 1 });
  expect(result.hasMore).toBe(false);
  expect(result.items).toMatchObject([
    { city: "甲市", ward: "北区", town: "桜町" },
  ]);
  expect(suggest("桜", { offset: 1 }).items).toEqual([]);
  expect(suggest("桜町", { limit: 1 })).toMatchObject({
    items: [{ match: "exact", city: "甲市", ward: "北区" }],
    hasMore: false,
  });
});

it("完全一致を先に返し、32件・1024件の境界をまたぐ前方一致は住所の登録順に戻す", async () => {
  // 先頭の都道府県と市で2 ID。町域はキーの辞書順と逆に登録する。
  const towns = Array.from({ length: 1056 }, (_, i) => `桜${2999 - i}`);
  const data = await buildCorpus(
    [...towns, "桜"].map((town) => ({ ...base, town })),
  );
  const { suggest } = createAddressSearch(packAddressIndex(data));
  const expected = ["桜", ...towns];
  for (const offset of [0, 29, 61, 1021, 1053, 1057, 0]) {
    const { items, hasMore } = suggest("桜", { offset, limit: 4 });
    expect(items.map(({ town }) => town)).toEqual(
      expected.slice(offset, offset + 4),
    );
    expect(hasMore).toBe(offset + 4 < expected.length);
    // 別の検索で前のビット集合を使い回しても、候補は混ざらない。
    expect(suggest("桜2153").items.map(({ town }) => town)).toEqual(["桜2153"]);
  }
});
