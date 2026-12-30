import { normalizeAddressInput } from "../normalize";
import type { PostalCandidate, PostalCodeResult } from "../reverse";
import { matchesNumber, type PostalRule as Rule } from "./condition";
import { floorCondition } from "./floor";

type Town = { address: string; rules: Rule[] | undefined };

// 「その他」は明示条件をすべて判定して、どれにも該当しない場合だけ選ぶ。
function selectNumberRules(rules: Rule[], number: string) {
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

function collectCandidates(towns: Town[], number: string, floor?: string) {
  const candidates: PostalCandidate[] = [];
  let missing = false;
  let uncertain = false;
  for (const { address, rules } of towns) {
    if (!rules) {
      missing = true;
      continue;
    }
    // 番地を判定できない場合は全候補を残す。指定階がない場合は空配列を保つ。
    const selected = floor
      ? rules.filter(
          ([, condition]) => normalizeAddressInput(condition) === floor,
        )
      : selectNumberRules(rules, number);
    if (!selected?.length) uncertain = true;
    for (const [postalCode, condition] of selected ?? rules)
      candidates.push({ source: "ken_all", address, postalCode, condition });
  }
  return { candidates, missing, uncertain };
}

type TownQuery = {
  towns: Town[];
  hasNonTown: boolean;
  number?: string;
  rest?: string;
};

/** 辞書を参照せず、解析済みの町域と番地・階から標準郵便番号を判定する。 */
export function resolveTowns({
  towns,
  hasNonTown,
  number = "",
  rest = "",
}: TownQuery): PostalCodeResult {
  if (!towns.length)
    return { status: "notFound", postalCode: null, codes: [], candidates: [] };
  const floor = rest && !number ? floorCondition(rest) : undefined;
  const { candidates, missing, uncertain } = collectCandidates(
    towns,
    number,
    floor,
  );
  const codes = [...new Set(candidates.map((c) => c.postalCode))];
  const result = { postalCode: null, codes, candidates };
  if (rest && !floor)
    return { ...result, status: "unresolved", reason: "unparsed" };
  if (hasNonTown || missing)
    return { ...result, status: "unresolved", reason: "unmatched" };
  const gridWithoutUnit =
    /^\d+$/.test(number) &&
    codes.length > 1 &&
    candidates.every(
      (c) => c.address.startsWith("北海道") && /[条線]$/.test(c.condition),
    );
  if (uncertain && (floor || (number && !gridWithoutUnit)))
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
