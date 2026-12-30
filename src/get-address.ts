import { load as loadKana } from "./__generated__/kana.cjs";
import { officeTable } from "./address/office";
import { createKanaReader } from "./kana";
import { normalizePostalCode } from "./normalize";
import { createPostalTable } from "./parse-chunk";
import { postalBlocks } from "./postal-blocks";
import type { Address } from "./types";

const lookup = createPostalTable(
  postalBlocks,
  officeTable.lookup,
  createKanaReader(loadKana, postalBlocks, officeTable.lookup),
);

/**
 * 郵便番号から住所情報を取得する。
 *
 * @param postalCode - 郵便番号（ハイフンあり/なし両対応、全角数字対応）
 * @returns 住所情報。見つからない場合は null。同一郵便番号が両データに存在する場合は事業所データを優先。
 */
export function getAddress(postalCode: string): Address | null {
  const normalized = normalizePostalCode(postalCode);
  const result = normalized === null ? null : lookup(normalized);
  return result && { ...result };
}
