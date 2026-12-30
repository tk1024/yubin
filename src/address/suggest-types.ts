export const fields = ["prefecture", "county", "city", "ward", "town"] as const;

export type SuggestLevel = (typeof fields)[number];
export type SuggestItem = Record<SuggestLevel, string> & {
  address: string;
  level: SuggestLevel;
  match: "exact" | "prefix";
};
export type SuggestOptions = {
  /** 先頭から読み飛ばす件数。既定は0。 */
  offset?: number;
  /** 取得する最大件数。既定は20。 */
  limit?: number;
};
export type SuggestResult = { items: SuggestItem[]; hasMore: boolean };
