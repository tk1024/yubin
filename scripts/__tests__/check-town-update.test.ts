import { expect, it } from "vitest";
import { checkTownUpdate } from "../check-town-update";

const snapshot = {
  url: "https://example.org/mt_town/mt_town_all.csv.zip",
  lastModified: "2026-12-24T15:40:48.000Z",
};
const entry = {
  description: `最終更新日: ${snapshot.lastModified}`,
  modified: "2026-12-24T22:18:45.000Z",
  distribution: [
    { accessURL: "https://example.org/about" },
    { accessURL: snapshot.url },
  ],
};

it("カタログの更新がZIPより新しくても、説明欄の日付が同じなら更新なし", () => {
  const other = {
    ...entry,
    distribution: [{ accessURL: `${snapshot.url}.old` }],
    description: "{{description}}",
  };
  expect(checkTownUpdate(snapshot, { dataset: [other, entry] })).toEqual({
    updated: false,
    latest: snapshot.lastModified,
  });
});

it("町字マスターの更新を検出する", () => {
  const latest = "2026-12-25T00:00:00.000Z";
  expect(
    checkTownUpdate(snapshot, {
      dataset: [{ ...entry, description: `最終更新日: ${latest}` }],
    }),
  ).toEqual({ updated: true, latest });
});

it("配布URLの欠落と重複を検出する", () => {
  for (const dataset of [[], [entry, entry]]) {
    expect(() => checkTownUpdate(snapshot, { dataset })).toThrow(/配布URL/);
  }
});

it.each([
  undefined,
  "{{description}}",
  "最終更新日: 2026-02-30T00:00:00.000Z",
  "最終更新日: 2026-12-25T00:00:00.000Z\nlatest=x",
])("不正な更新日を拒否する: %s", (description) => {
  expect(() =>
    checkTownUpdate(snapshot, { dataset: [{ ...entry, description }] }),
  ).toThrow(/不正/);
});

it("保存済みの日時が不正、または配布元より新しい場合は中断する", () => {
  const feed = { dataset: [entry] };
  expect(() =>
    checkTownUpdate({ ...snapshot, lastModified: "" }, feed),
  ).toThrow(/不正/);
  expect(() =>
    checkTownUpdate({ ...snapshot, lastModified: entry.modified }, feed),
  ).toThrow(/後退/);
});
