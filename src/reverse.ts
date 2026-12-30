import { load } from "./__generated__/reverse.cjs";
import type { PostalRule as Rule } from "./address/condition";
import { nationalIndex } from "./address/national";
import { type OfficeCandidate, officeCandidates } from "./address/office";
import { parseAddress } from "./address/parse";
import { resolveTowns } from "./address/resolve-towns";
import { decodeRules } from "./address/rules";
import { createAddressSearch } from "./address/search";
import { chunkReader } from "./dictionary";
import { normalizeAddressInput } from "./normalize";

export type ReverseOptions = { companyName?: string };
export type PostalCandidate =
  | OfficeCandidate
  | {
      source: "ken_all";
      address: string;
      postalCode: string;
      condition: string;
    };
export type PostalCodeResult = {
  codes: string[];
  candidates: PostalCandidate[];
} & (
  | { status: "unique"; postalCode: string }
  | {
      status: "ambiguous";
      postalCode: null;
      reason: "address" | "condition" | "office";
    }
  | {
      status: "unresolved";
      postalCode: null;
      reason: "unparsed" | "unmatched" | "condition" | "office";
    }
  | { status: "notFound"; postalCode: null }
);

const reverseChunk = chunkReader(load);
let extra: ReturnType<typeof createAddressSearch> | null | undefined;
function supplementIndex() {
  if (extra === undefined) {
    const bytes = reverseChunk("supplement");
    extra = bytes ? createAddressSearch(bytes) : null;
  }
  return extra ?? undefined;
}
const cache = new Map<string, Map<string, Rule[]>>();
function findRules(prefecture: string, address: string) {
  let block = cache.get(prefecture);
  if (!block) {
    const bytes = reverseChunk(prefecture);
    if (!bytes) return;
    block = decodeRules(
      bytes,
      nationalIndex.getDictionary().addressAt,
      supplementIndex()?.getDictionary().addressAt,
    );
    cache.set(prefecture, block);
  }
  return block.get(normalizeAddressInput(address));
}

function resolveOffice(
  text: string,
  companyName?: string,
): PostalCodeResult | undefined {
  const split = text.search(/\s/);
  if (companyName === undefined && split < 0) return;
  const candidates =
    companyName === undefined
      ? officeCandidates(text.slice(0, split), text.slice(split))
      : officeCandidates(text, companyName);
  const codes = [...new Set(candidates.map((c) => c.postalCode))];
  if (!codes.length) {
    // 空白は番地や階の前にも入る。宛名欄に指定された場合は標準番号へ戻さない。
    if (companyName !== undefined)
      return {
        status: "unresolved",
        reason: "office",
        postalCode: null,
        candidates,
        codes,
      };
    return;
  }
  if (codes.length > 1)
    return {
      status: "ambiguous",
      reason: "office",
      postalCode: null,
      candidates,
      codes,
    };
  return { status: "unique", postalCode: codes[0], candidates, codes };
}

// 事業所の登録住所との照合には適用せず、標準番号の逆引きだけで補正する。
function normalizeCityName(text: string) {
  return text
    .replace(/^(兵庫県)?宝塚市/, "$1宝塚市")
    .replace(/^(宮城県)?塩釜市/, "$1塩竈市");
}

/** 住所と宛先が一致する事業所、または町域と条件に対応する標準郵便番号を調べる。 */
export function resolvePostalCode(
  input: string,
  options: ReverseOptions = {},
): PostalCodeResult {
  const raw = input.trim();
  const office = resolveOffice(raw, options.companyName);
  if (office) return office;
  const parsed = parseAddress(normalizeCityName(raw), supplementIndex());
  const towns = parsed.candidates
    .filter((c) => c.level === "town")
    .map(({ prefecture, address }) => ({
      address,
      rules: findRules(prefecture, address),
    }));
  return resolveTowns({
    towns,
    hasNonTown: towns.length !== parsed.candidates.length,
    number: parsed.number?.normalized,
    rest: parsed.rest?.normalized,
  });
}

/** 郵便番号を一意に確定できた場合のみ7桁の文字列を返す。 */
export function getPostalCode(
  input: string,
  options?: ReverseOptions,
): string | null {
  return resolvePostalCode(input, options).postalCode;
}
