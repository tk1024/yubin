import { deflateSync, strToU8 } from "fflate";
import { normalizeAddressInput } from "../src/normalize";
import { buildCorpus } from "./address-corpus";
import { readKenAll } from "./postal-rows";

type Region = {
  prefecture: string;
  county: string;
  city: string;
  ward: string;
};
type Town = Region & { town: string };
type Rule = [postalCode: string, condition: string];

// 町字マスターと表記の異なる町域だけ日本郵便の表記で索引を補う。
export async function reverseData(
  dir: string,
  national: Awaited<ReturnType<typeof buildCorpus>>,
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
  for (const row of readKenAll(dir)) {
    const { prefecture, city, postalCode } = row;
    if (
      row.town.includes("以下に掲載がない場合") ||
      /の次に.*番地.*がくる場合/.test(row.town) ||
      (row.town.endsWith("一円") && row.town !== "一円")
    )
      continue;
    const open = row.town.indexOf("（");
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
      if (!towns.has(address)) {
        const region = regions.get(prefecture + city) ?? {
          prefecture,
          city,
          county: "",
          ward: "",
        };
        extras.push({ ...region, town });
      }
    }
  }
  const chunks: Record<string, string> = {};
  for (const [prefecture, block] of blocks) {
    chunks[prefecture] = Buffer.from(
      deflateSync(strToU8(JSON.stringify([...block]))),
    ).toString("base64");
  }
  return { chunks, extra: extras.length ? await buildCorpus(extras) : null };
}
