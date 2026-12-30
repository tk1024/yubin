import { postingRange } from "../../src/address/search";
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
  if (!q) return result;
  const [start, exactEnd, end] = postingRange(search, data.postings, q);
  for (let i = start; i < end; i++) {
    const packed = data.postings[i];
    if (q.length <= (packed & 255)) continue;
    const address = data.addresses[packed >>> 8];
    if (!result.has(address)) result.set(address, i < exactEnd);
    if (result.size === limit) break;
  }
  return result;
}
