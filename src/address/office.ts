import { load } from "../__generated__/offices.cjs";
import { chunkReader } from "../dictionary";
import { normalizeAddressInput } from "../normalize";
import { createOfficeTable } from "./office-table";

export type OfficeCandidate = {
  source: "jigyosyo";
  address: string;
  companyName: string;
  postalCode: string;
  condition: "";
};

export const officeTable = createOfficeTable(chunkReader(load));

export function officeCandidates(
  address: string,
  name: string,
): OfficeCandidate[] {
  if (!address) return [];
  const query = normalizeAddressInput(address);
  const result: OfficeCandidate[] = [];
  for (const [
    companyName,
    prefecture,
    local,
    postalCode,
    alias,
  ] of officeTable.byName(name)) {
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
