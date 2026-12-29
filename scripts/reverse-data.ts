import { deflateSync, strToU8 } from "fflate";
import type { PostalRule as Rule } from "../src/address/condition";
import { normalizeAddressInput } from "../src/normalize";
import { buildCorpus } from "./address-corpus";
import { readKenAll } from "./postal-rows";
import { RegionalNames } from "./regional";

type Region = {
  prefecture: string;
  county: string;
  city: string;
  ward: string;
};
type Town = Region & { town: string };

// 町字マスターと表記の異なる町域だけ日本郵便の表記で索引を補う。
export async function reverseData(
  dir: string,
  national: Awaited<ReturnType<typeof buildCorpus>>,
  regional = new RegionalNames(),
) {
  const regions = new Map<string, Region>();
  const towns = new Set<string>();
  const { lengths, payload } = national;
  payload.addresses.forEach((address, id) => {
    const [pref, county, city, ward, town] = lengths.subarray(
      id * 5,
      id * 5 + 5,
    );
    if (town) towns.add(normalizeAddressInput(address));
    else if (city || ward)
      regions.set(address, {
        prefecture: address.slice(0, pref),
        county: address.slice(pref, pref + county),
        city: address.slice(pref + county, pref + county + city),
        ward: address.slice(pref + county + city),
      });
  });
  const extras: Town[] = [];
  const blocks = new Map<string, Map<string, Rule[]>>();
  const entries: Town[] = [];
  for (const row of readKenAll(dir)) {
    const { prefecture, city, postalCode } = row;
    if (
      row.town.includes("以下に掲載がない場合") ||
      /の次に.*番地.*がくる場合/.test(row.town) ||
      (row.town.endsWith("一円") && row.town !== "一円")
    )
      continue;
    // 「名駅ミッドランドスクエア（高層棟）（１階）」の棟名は照合に必要。
    const floor = /（(?:[０-９0-9]+階|地階・階層不明)）$/.exec(row.town);
    const open = floor?.index ?? row.town.indexOf("（");
    const town = open < 0 ? row.town : row.town.slice(0, open);
    if (!town || (open >= 0 && !row.town.endsWith("）")))
      throw new Error(`Invalid postal town: ${row.town}`);
    const condition = open < 0 ? "" : row.town.slice(open + 1, -1);
    const address = normalizeAddressInput(prefecture + city + town);
    let block = blocks.get(prefecture);
    if (!block) {
      block = new Map();
      blocks.set(prefecture, block);
    }
    const rules = block.get(address);
    if (rules) rules.push([postalCode, condition]);
    else {
      block.set(address, [[postalCode, condition]]);
      const region = regions.get(prefecture + city) ?? {
        prefecture,
        city,
        county: "",
        ward: "",
      };
      const entry = { ...region, town: normalizeAddressInput(town) };
      entries.push(entry);
      if (!towns.has(address)) extras.push(entry);
    }
  }
  // 公式の町域表記を優先し、別表記同士の衝突は全候補を保持する。
  const generated = new Map<string, Rule[]>();
  for (const entry of entries) {
    const { prefecture, county, city, ward, town } = entry;
    const region = prefecture + county + city + ward;
    const block = blocks.get(prefecture);
    const rules = block?.get(region + town);
    if (!block || !rules) continue;
    regional.aliases(region, town, rules, towns, (alias, rows) => {
      const key = region + alias;
      let list = generated.get(key);
      if (!list) {
        if (block.has(key)) return;
        list = [];
        generated.set(key, list);
        block.set(key, list);
        if (!towns.has(key)) extras.push({ ...entry, town: alias });
      }
      for (const row of rows) {
        if (
          !list.some(
            (r) => r[0] === row[0] && r[1] === row[1] && r[2] === row[2],
          )
        )
          list.push(row);
      }
    });
  }
  const chunks: Record<string, string> = {};
  for (const [prefecture, block] of blocks) {
    chunks[prefecture] = Buffer.from(
      deflateSync(strToU8(JSON.stringify([...block]))),
    ).toString("base64");
  }
  return { chunks, extra: extras.length ? await buildCorpus(extras) : null };
}
