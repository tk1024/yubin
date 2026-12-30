import { expect, it } from "vitest";
import type { PostalRule } from "../address/condition";
import { resolveTowns } from "../address/resolve-towns";

const rules: PostalRule[] = [
  ["1000001", "１〜３番地"],
  ["1000002", "その他"],
];
const town = { address: "町", rules };
const query = { towns: [town], hasNonTown: false };

it("番地の単位がなければ全候補を保持し、範囲外が確定したときだけその他を使う", () => {
  expect(resolveTowns({ ...query, number: "4" })).toEqual({
    status: "unresolved",
    reason: "condition",
    postalCode: null,
    codes: ["1000001", "1000002"],
    candidates: rules.map(([postalCode, condition]) => ({
      source: "ken_all",
      address: town.address,
      postalCode,
      condition,
    })),
  });
  expect(resolveTowns({ ...query, number: "4番地" }).postalCode).toBe(
    "1000002",
  );
});

it("指定階に該当する行がなければ別の階を候補にしない", () => {
  expect(
    resolveTowns({
      towns: [{ address: "ビル", rules: [["1000001", "１階"]] }],
      hasNonTown: false,
      rest: "2階",
    }),
  ).toEqual({
    status: "unresolved",
    reason: "condition",
    postalCode: null,
    codes: [],
    candidates: [],
  });
});

it("条件の判定より町域の未対応、さらに未解釈の文字列を優先する", () => {
  const incomplete = {
    ...query,
    towns: [town, { address: "別の町", rules: undefined }],
    number: "4",
  };
  expect(resolveTowns(incomplete)).toMatchObject({ reason: "unmatched" });
  expect(resolveTowns({ ...incomplete, rest: "未知の建物" })).toMatchObject({
    reason: "unparsed",
  });
  expect(resolveTowns({ ...query, hasNonTown: true })).toMatchObject({
    reason: "unmatched",
  });
});

it("町域なしと、番地未入力で複数番号が残る場合を区別する", () => {
  expect(resolveTowns({ ...query, towns: [] })).toEqual({
    status: "notFound",
    postalCode: null,
    codes: [],
    candidates: [],
  });
  expect(resolveTowns(query)).toMatchObject({
    status: "ambiguous",
    reason: "condition",
  });
  expect(
    resolveTowns({ ...query, towns: [town, { address: "別町", rules }] }),
  ).toMatchObject({
    status: "ambiguous",
    reason: "address",
  });
});

it("北海道の条・線は数字だけでは番号を確定しない", () => {
  expect(
    resolveTowns({
      towns: [
        {
          address: "北海道の町",
          rules: [
            ["1000001", "１条"],
            ["1000002", "２線"],
          ],
        },
      ],
      hasNonTown: false,
      number: "1",
    }),
  ).toMatchObject({
    status: "ambiguous",
    reason: "condition",
    codes: ["1000001", "1000002"],
  });
});
