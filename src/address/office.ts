import { inflateSync, strFromU8 } from "fflate";
import { offices } from "../__generated__/offices.cjs";
import { base64ToBytes } from "../base64";
import { normalizeAddressInput } from "../normalize";
import { type OfficeRow, officeKey } from "./office-key";

export type OfficeCandidate = {
  source: "jigyosyo";
  address: string;
  companyName: string;
  postalCode: string;
  condition: "";
};

const cache = new Map<number, Map<string, OfficeRow[]>>();

export function officeCandidates(
  address: string,
  name: string,
): OfficeCandidate[] {
  const key = officeKey(name);
  const bytes = offices[key.length];
  if (!bytes || !address) return [];
  let group = cache.get(key.length);
  if (!group) {
    const rows: OfficeRow[] = JSON.parse(
      strFromU8(inflateSync(base64ToBytes(bytes))),
    );
    group = new Map();
    for (const row of rows) {
      const label = officeKey(row[0]);
      const entries = group.get(label) ?? [];
      entries.push(row);
      group.set(label, entries);
    }
    cache.set(key.length, group);
  }
  const query = normalizeAddressInput(address);
  const result: OfficeCandidate[] = [];
  for (const [companyName, prefecture, local, postalCode, alias] of group.get(
    key,
  ) ?? []) {
    const target = query.startsWith(prefecture)
      ? query.slice(prefecture.length)
      : query;
    if (
      target !== normalizeAddressInput(local) &&
      (!alias || target !== normalizeAddressInput(alias))
    )
      continue;
    result.push({
      source: "jigyosyo",
      companyName,
      address: prefecture + local,
      postalCode,
      condition: "",
    });
  }
  return result;
}
