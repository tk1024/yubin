import { matches } from "../../src/address/search";
import { normalizeAddressInput } from "../../src/normalize";
import type { Payload } from "../address-corpus";
import type { Search } from "./types";

export function suggest(
  search: Search,
  data: Payload,
  input: string,
  limit = 20,
) {
  const q = normalizeAddressInput(input);
  const result = new Map<string, boolean>();
  for (const { id, exact } of matches(search, data.postings, q)) {
    const address = data.addresses[id];
    if (!result.has(address)) result.set(address, exact);
    if (result.size === limit) break;
  }
  return result;
}
