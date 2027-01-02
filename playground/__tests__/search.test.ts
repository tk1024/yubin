import { expect, it, vi } from "vitest";
import { suggest } from "../../src/suggest";
import { loadLookup, planSearch, snippet } from "../search";

// pnpm test はパッケージのビルド前にも実行する。
vi.mock("yubin", () => import("../../src/index"));
vi.mock("yubin/lite", () => import("../../src/lite"));
vi.mock("yubin/reverse", () => import("../../src/reverse"));
vi.mock("yubin/async/suggest", () => ({
  preload: async () => {},
  suggest: async (...args: Parameters<typeof suggest>) => suggest(...args),
}));

it.each([
  false,
  true,
])("順引きの表示と読み仮名の有無が一致する（lite=%s）", async (lite) => {
  const search = planSearch("postal", "150-0001", lite, 0);
  expect(snippet(search)).toBe(
    `import { getAddress } from "yubin${lite ? "/lite" : ""}";\n\nconst result = getAddress("150-0001");`,
  );
  const lookup = await loadLookup(search);
  const { value } = await lookup();
  expect(value).toMatchObject({ town: "神宮前" });
  expect(value && "townKana" in value).toBe(!lite);
});

it("逆引きで詳細版のコード例と判定結果を返す", async () => {
  const search = planSearch("reverse", "大阪市北区梅田", true, 0);
  expect(snippet(search)).toBe(
    'import { resolvePostalCode } from "yubin/reverse";\n\nconst result = resolvePostalCode("大阪市北区梅田");',
  );
  const lookup = await loadLookup(search);
  expect((await lookup()).value).toMatchObject({
    status: "unique",
    postalCode: "5300001",
  });
});

it("ページを変更しても先の検索の引数と表示コードを保つ", async () => {
  const first = planSearch("suggest", "中央区", false, 0);
  const next = planSearch("suggest", "中央区", false, 10);
  expect(snippet(next)).toBe(
    'import { suggest } from "yubin/async/suggest";\n\nconst result = await suggest("中央区", {\n  limit: 10,\n  offset: 10,\n});',
  );
  const lookup = await loadLookup(next);
  const initial = await loadLookup(first);
  expect((await lookup()).value).toEqual(
    suggest("中央区", { limit: 10, offset: 10 }),
  );
  expect((await initial()).value).toEqual(
    suggest("中央区", { limit: 10, offset: 0 }),
  );
});

it("引用符と改行を含む入力を文字列リテラルとして表示する", () => {
  const input = '日本橋"\n<script>';
  expect(snippet(planSearch("reverse", input, false, 0))).toContain(
    `resolvePostalCode(${JSON.stringify(input)})`,
  );
});
