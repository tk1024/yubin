import { normalizeAddressInput } from "../src/normalize";

const digits = "〇一二三四五六七八九";
const joNumbers = new Map<string, number>();
for (let n = 1; n <= 99; n++) {
  const tens = Math.floor(n / 10);
  const prefix = tens === 0 ? "" : tens === 1 ? "十" : `${digits[tens]}十`;
  joNumbers.set(prefix + (n % 10 ? digits[n % 10] : ""), n);
}

// 辞書の町域名に限り「二十四軒一条」の「二十四軒」などを残す。
export function joAlias(town: string): string | undefined {
  const match =
    /([〇零一二三四五六七八九十百千万0-9０-９]+)(条[東西南北]?)$/.exec(town);
  if (!match) return undefined;
  const value = joNumbers.get(match[1]);
  if (value === undefined) return undefined;
  return `${town.slice(0, match.index)}${value}${match[2]}`;
}

// 日本郵便の「１条〜３条」「１〜１２線」のような単一範囲だけを展開する。
export function gridAliases(condition: string): string[] {
  const match = /^([1-9]\d?)(?:([条線]?)〜([1-9]\d?))?([条線])$/.exec(
    normalizeAddressInput(condition),
  );
  if (!match || (match[2] && match[2] !== match[4])) return [];
  const start = Number(match[1]);
  const end = Number(match[3] ?? match[1]);
  if (start > end) return [];
  return Array.from(
    { length: end - start + 1 },
    (_, i) => `${start + i}${match[4]}`,
  );
}
