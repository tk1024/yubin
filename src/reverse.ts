import { load } from "./__generated__/reverse.cjs";
import { matchesNumber, type PostalRule as Rule } from "./address/condition";
import { floorCondition } from "./address/floor";
import { nationalIndex } from "./address/national";
import { type OfficeCandidate, officeCandidates } from "./address/office";
import { parseAddress } from "./address/parse";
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
      nationalIndex.getDictionary().addresses,
      supplementIndex()?.getDictionary().addresses ?? [],
    );
    cache.set(prefecture, block);
  }
  return block.get(normalizeAddressInput(address));
}

// 「その他」は明示条件をすべて判定して、どれにも該当しない場合だけ選ぶ。
function select(rules: Rule[], number: string) {
  // 無条件の行があり、どの条件でも同じ番号なら追加情報は不要。
  if (
    rules.some(([, condition]) => !condition) &&
    rules.every(([code]) => code === rules[0][0])
  )
    return rules;
  const matches: Rule[] = [],
    fallback: Rule[] = [];
  for (const rule of rules) {
    const [, condition, matched] = rule;
    if (condition === "その他") {
      fallback.push(rule);
      continue;
    }
    if (matched || !condition || condition === "次のビルを除く") {
      matches.push(rule);
      continue;
    }
    const hit = matchesNumber(condition, number);
    if (hit === undefined) return;
    if (hit) matches.push(rule);
  }
  if (matches.length) return matches;
  if (fallback.length < rules.length && fallback.length) return fallback;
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

/** 住所と宛先が一致する事業所、または町域と条件に対応する標準郵便番号を調べる。 */
export function resolvePostalCode(
  input: string,
  options: ReverseOptions = {},
): PostalCodeResult {
  const raw = input.trim();
  const office = resolveOffice(raw, options.companyName);
  if (office) return office;
  const text = raw
    .replace(/^(兵庫県)?宝塚市/, "$1宝塚市")
    .replace(/^(宮城県)?塩釜市/, "$1塩竈市");
  const parsed = parseAddress(text, supplementIndex());
  const candidates: PostalCandidate[] = [];
  const towns = parsed.candidates.filter((c) => c.level === "town");
  if (!towns.length)
    return { status: "notFound", postalCode: null, codes: [], candidates };
  let missing = towns.length !== parsed.candidates.length;
  let uncertain = false;
  const floor =
    parsed.rest && !parsed.number
      ? floorCondition(parsed.rest.normalized)
      : undefined;
  for (const { prefecture, address } of towns) {
    const rules = findRules(prefecture, address);
    if (!rules) {
      missing = true;
      continue;
    }
    const selected = floor
      ? rules.filter(
          ([, condition]) => normalizeAddressInput(condition) === floor,
        )
      : select(rules, parsed.number?.normalized ?? "");
    if (!selected?.length) uncertain = true;
    for (const [postalCode, condition] of selected ?? rules)
      candidates.push({ source: "ken_all", address, postalCode, condition });
  }
  const codes = [...new Set(candidates.map((c) => c.postalCode))];
  const result = { postalCode: null, codes, candidates };
  if (parsed.rest && !floor)
    return { ...result, status: "unresolved", reason: "unparsed" };
  if (missing) return { ...result, status: "unresolved", reason: "unmatched" };
  const gridWithoutUnit =
    parsed.number &&
    /^\d+$/.test(parsed.number.normalized) &&
    codes.length > 1 &&
    candidates.every(
      (c) => c.address.startsWith("北海道") && /[条線]$/.test(c.condition),
    );
  if (uncertain && (floor || (parsed.number && !gridWithoutUnit)))
    return { ...result, status: "unresolved", reason: "condition" };
  if (codes.length > 1)
    return {
      ...result,
      status: "ambiguous",
      reason: towns.length > 1 ? "address" : "condition",
    };
  if (uncertain || codes.length !== 1)
    return { ...result, status: "unresolved", reason: "condition" };
  return { ...result, status: "unique", postalCode: codes[0] };
}

/** 郵便番号を一意に確定できた場合のみ7桁の文字列を返す。 */
export function getPostalCode(
  input: string,
  options?: ReverseOptions,
): string | null {
  return resolvePostalCode(input, options).postalCode;
}
