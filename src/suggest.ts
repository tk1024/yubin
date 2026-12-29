import { dictionary } from "./__generated__/suggest";
import {
  createAddressSearch,
  type SuggestOptions,
  type SuggestResult,
} from "./address/search";
import { base64ToBytes } from "./base64";

export type {
  SuggestItem,
  SuggestLevel,
  SuggestOptions,
  SuggestResult,
} from "./address/search";

const search = createAddressSearch(() => base64ToBytes(dictionary));

/** 全国の住所を町名まで検索し、完全一致の候補から順に返す。 */
export function suggest(
  input: string,
  options?: SuggestOptions,
): SuggestResult {
  return search(input, options);
}
