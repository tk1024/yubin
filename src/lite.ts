import { load } from "./__generated__/chunks.cjs";
import { officeTable } from "./address/office";
import { chunkReader } from "./dictionary";
import { normalizePostalCode } from "./normalize";
import { createPostalTable } from "./parse-chunk";
import type { LiteAddress } from "./types";

export { normalizePostalCode };
export type { LiteAddress };

const lookup = createPostalTable(chunkReader(load), officeTable.lookup);

/** 読み仮名の辞書を読み込まずに郵便番号から住所情報を取得する。 */
export function getAddress(postalCode: string): LiteAddress | null {
  const normalized = normalizePostalCode(postalCode);
  const result = normalized === null ? null : lookup(normalized);
  return result && { ...result };
}
