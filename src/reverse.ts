import { inflateSync, strFromU8 } from "fflate";
import { chunks, supplement } from "./__generated__/reverse";
import { matchesNumber, type PostalRule as Rule } from "./address/condition";
import { parseAddress } from "./address/parse";
import { createAddressSearch } from "./address/search";
import { base64ToBytes } from "./base64";
import { normalizeAddressInput } from "./normalize";

export type PostalCandidate = {
  address: string;
  postalCode: string;
  condition: string;
};
export type PostalCodeResult = {
  codes: string[];
  candidates: PostalCandidate[];
} & (
  | { status: "unique"; postalCode: string }
  | { status: "ambiguous"; postalCode: null; reason: "address" | "condition" }
  | {
      status: "unresolved";
      postalCode: null;
      reason: "unparsed" | "unmatched" | "condition";
    }
  | { status: "notFound"; postalCode: null }
);

const extra = supplement
  ? createAddressSearch(() => base64ToBytes(supplement))
  : undefined;
const cache = new Map<string, Map<string, Rule[]>>();
function findRules(prefecture: string, address: string) {
  let block = cache.get(prefecture);
  if (!block) {
    const bytes = chunks[prefecture];
    if (!bytes) return;
    block = new Map<string, Rule[]>(
      JSON.parse(strFromU8(inflateSync(base64ToBytes(bytes)))),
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

/** 入力と一致する全町域の標準郵便番号を調べる。 */
export function resolvePostalCode(input: string): PostalCodeResult {
  const text = input
    .trimStart()
    .replace(/^(兵庫県)?宝塚市/, "$1宝塚市")
    .replace(/^(宮城県)?塩釜市/, "$1塩竈市");
  const parsed = parseAddress(text, extra);
  const candidates: PostalCandidate[] = [];
  const towns = parsed.candidates.filter((c) => c.level === "town");
  if (!towns.length)
    return { status: "notFound", postalCode: null, codes: [], candidates };
  let missing = towns.length !== parsed.candidates.length;
  let uncertain = false;
  for (const { prefecture, address } of towns) {
    const rules = findRules(prefecture, address);
    if (!rules) {
      missing = true;
      continue;
    }
    const selected = select(rules, parsed.number?.normalized ?? "");
    if (!selected) uncertain = true;
    for (const [postalCode, condition] of selected ?? rules)
      candidates.push({ address, postalCode, condition });
  }
  const codes = [...new Set(candidates.map((c) => c.postalCode))];
  const result = { postalCode: null, codes, candidates };
  if (parsed.rest)
    return { ...result, status: "unresolved", reason: "unparsed" };
  if (missing) return { ...result, status: "unresolved", reason: "unmatched" };
  const gridWithoutUnit =
    parsed.number &&
    /^\d+$/.test(parsed.number.normalized) &&
    codes.length > 1 &&
    candidates.every(
      (c) => c.address.startsWith("北海道") && /[条線]$/.test(c.condition),
    );
  if (uncertain && parsed.number && !gridWithoutUnit)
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

/** 標準郵便番号を一意に確定できた場合のみ7桁の文字列を返す。 */
export function getPostalCode(input: string): string | null {
  return resolvePostalCode(input).postalCode;
}
