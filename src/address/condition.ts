import { normalizeAddressInput } from "../normalize";

// 別表記そのものが通り名・小字・条線の条件を満たす場合だけ matched を立てる。
export type PostalRule = [postalCode: string, condition: string, matched?: 1];

// 列挙に未対応の表記が混じる場合は、途中で一致しても判定しない。
function includesNumber(list: string, value: number): boolean | undefined {
  let found = false;
  for (const part of list.split("、")) {
    const range = /^(\d+)(?:〜(\d+))?$/.exec(part);
    if (!range) return undefined;
    const start = Number(range[1]);
    const end = Number(range[2] ?? range[1]);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start > end
    )
      return undefined;
    if (start <= value && value <= end) found = true;
  }
  return found;
}

/** 町域の括弧内と、解析済みの番地を照合する。単位が不明な場合は「その他」に落とさない。 */
export function matchesNumber(
  condition: string,
  number: string,
): boolean | undefined {
  const rule = /^([\d、〜]+)(丁目|番地)(?:「([\d、〜]+)\2を除く」)?$/.exec(
    normalizeAddressInput(condition),
  );
  if (!rule) return undefined;
  // 丁目は後ろに街区番号が続く場合も読める。番地は枝番が別条件になり得る。
  const input =
    rule[2] === "丁目" ? /^(\d+)丁目/.exec(number) : /^(\d+)番地$/.exec(number);
  if (!input) return undefined;
  const value = Number(input[1]);
  if (!Number.isSafeInteger(value)) return undefined;
  const included = includesNumber(rule[1], value);
  const excluded = rule[3] ? includesNumber(rule[3], value) : false;
  if (included === undefined || excluded === undefined) return undefined;
  return included && !excluded;
}
