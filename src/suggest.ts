import { nationalIndex } from "./address/national";
import type { SuggestOptions, SuggestResult } from "./address/suggest-types";

export type {
  SuggestItem,
  SuggestLevel,
  SuggestOptions,
  SuggestResult,
} from "./address/suggest-types";

/** 全国の住所を町名まで検索し、完全一致の候補から順に返す。 */
export function suggest(
  input: string,
  options?: SuggestOptions,
): SuggestResult {
  return nationalIndex.suggest(input, options);
}
