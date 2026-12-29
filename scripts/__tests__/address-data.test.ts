import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createAddressSearch } from "../../src/address/search";
import { buildAddressData } from "../address-data";
import { buildAddressIndex, buildSuggestIndex } from "../build-address-index";

let dir: string;
const townHeader =
  "lg_code,machiaza_id,pref,county,city,ward,oaza_cho,chome,koaza,machiaza_dist,koaza_aka_code,ablt_date,rsdt_addr_flg";
const linkHeader =
  "lg_code,machiaza_id,pref,county,city,ward,kyoto_st,oaza_cho,chome,koaza,machiaza_dist,post_code,dlt_date";
const town =
  "261041,0106111,京都府,,京都市,中京区,亀屋町,,釜座通竹屋町下る,,2,,0";
const link =
  "261041,0106111,京都府,,京都市,中京区,釜座通竹屋町下る,亀屋町,,,,6040094,";
const write = (name: string, lines: string[]) =>
  writeFile(join(dir, name), `${lines.join("\r\n")}\r\n`);
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "yubin-"));
  // 番号の重複・自治体間の同一ID・版ずれを再現する合成データ。
  await write(
    "utf_ken_all.csv",
    ["6040094", "6040094", "6040811"].map(
      (code, i) =>
        `26104,604,${code},,,,京都府,京都市中京区,町${i},0,0,0,1,0,0`,
    ),
  );
  await write("JIGYOSYO.CSV", [
    '26104,,"A,B",京都府,京都市中京区,亀屋町,１,6040094,604,中京,0,0,0',
  ]);
  await write("mt_town_all.csv", [
    townHeader,
    town,
    town.replace(/0$/, "1"),
    town.replace("261041", "261025"),
    town.replace("0106111", "0106222").replace("2,,0", "2,2025-01-01,0"),
  ]);
  await write("abr_post_code.csv", [
    linkHeader,
    link,
    link,
    link.replace("6040094", "6040811"),
    link.replace("0106111", ""),
    link.replace("0106111", "0106222"),
    link.replace("6040094", "9999999"),
    `${link.replace("0106111", "0106999")}2025-01-01`,
  ]);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it("順引きの集約前の全行を保持し、同一自治体・町字の番号だけをまとめる", async () => {
  const path = join(dir, "addresses.jsonl");
  await buildAddressData(dir, path);
  const rows = (await readFile(path, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(rows.filter((r) => r.source === "ken_all").map((r) => r.town)).toEqual(
    ["町0", "町1", "町2"],
  );
  expect(rows.find((r) => r.source === "jigyosyo")).toMatchObject({
    companyName: "A,B",
    postalCode: "6040094",
  });
  const towns = rows.filter((r) => r.source === "town");
  expect(towns).toHaveLength(3);
  expect(towns[0]).toMatchObject({
    machiazaId: "0106111",
    kyotoStreet: "釜座通竹屋町下る",
    koaza: "",
    postalCodes: ["6040094", "6040811"],
  });
  expect(towns.map((r) => r.residentialFlag)).toEqual(["0", "1", "0"]);
  expect(rows[rows.length - 1]).toMatchObject({
    source: "manifest",
    counts: { ken_all: 3, jigyosyo: 1, town: 3, unmatched: 3 },
    sources: [
      "utf_ken_all.csv",
      "JIGYOSYO.CSV",
      "mt_town_all.csv",
      "abr_post_code.csv",
    ].map((file) => ({
      file,
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    })),
  });
  expect(towns[1].postalCodes).toEqual(towns[0].postalCodes);
  expect(towns[2].postalCodes).toEqual([]);
  expect(
    rows
      .filter((r) => r.source === "unmatched")
      .map((r) => r.reason)
      .sort(),
  ).toEqual(["missingId", "missingPostalCode", "missingTown"]);
});

it("不正な列数で中断しても前回の出力を残す", async () => {
  const path = join(dir, "addresses.jsonl");
  await writeFile(path, "previous");
  await write("mt_town_all.csv", [townHeader, town, "261041,0106111"]);
  await expect(buildAddressData(dir, path)).rejects.toThrow(
    /mt_town_all.csv:3/,
  );
  expect(await readFile(path, "utf8")).toBe("previous");
});

it("他の自治体の番号を同一町字IDに結び付けない", async () => {
  const path = join(dir, "addresses.jsonl");
  await write("abr_post_code.csv", [
    linkHeader,
    link.replace("261041", "261025"),
  ]);
  await buildAddressData(dir, path);
  const rows = (await readFile(path, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(rows.find((r) => r.source === "unmatched")).toMatchObject({
    reason: "missingPostalCode",
    lgCode: "261025",
  });
  expect(
    rows.filter((r) => r.source === "town").flatMap((r) => r.postalCodes),
  ).toEqual([]);
});

it.each([
  "bad-id",
  "123456",
  "12345678",
])("桁数や形式が不正な町字IDを拒否する: %s", async (id) => {
  await write("mt_town_all.csv", [townHeader, town.replace("0106111", id)]);
  await expect(
    buildAddressData(dir, join(dir, "addresses.jsonl")),
  ).rejects.toThrow(/mt_town_all.csv:2/);
});

it("町字マスター単体から統合データと同じサジェスト辞書を生成する", async () => {
  const file = join(dir, "addresses.jsonl");
  await buildAddressData(dir, file);
  await rm(join(dir, "abr_post_code.csv"));
  const bytes = await buildSuggestIndex(dir);
  expect(bytes).toEqual(await buildAddressIndex(file));
  let loads = 0;
  const { suggest: search } = createAddressSearch(() => {
    loads++;
    return bytes;
  });
  expect(search("　").items).toEqual([]);
  expect(() => search("亀屋町", { limit: 0 })).toThrow(RangeError);
  expect(loads).toBe(0);
  expect(search("亀屋町").items.map((item) => item.address)).toEqual([
    "京都府京都市中京区亀屋町",
  ]);
  expect(search("京都市中京区").items[0].level).toBe("ward");
  expect(loads).toBe(1);
});
