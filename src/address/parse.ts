import { normalizeAddressInput } from "../normalize";
import { nationalIndex } from "./national";
import { numberLength } from "./number";
import { ruleId } from "./rules";
import type { SuggestItem } from "./suggest-types";

type Index = typeof nationalIndex;

// 入力の先頭から辞書にある間だけ伸ばす。前方一致だけの町名は採用しない。
function longestPlace(text: string, index: Index) {
  const candidates: (SuggestItem & { ruleId: number })[] = [];
  if (!text) return { length: 0, candidates };
  const { search, postings, item } = index.getDictionary();
  let length = 0;
  let key = 0;
  let lo = 0;
  let hi: number | undefined;
  for (let i = 1; i <= text.length; i++) {
    const [start, end, exact] = search(text.slice(0, i), lo, hi);
    if (start === end) break;
    // 次の文字が続くのは今回の前方一致だけ。完全一致のキーは除く。
    lo = exact ? start + 1 : start;
    hi = end;
    if (exact) {
      length = i;
      key = start;
      if (lo === hi) break;
    }
  }
  if (length) {
    // 表示件数で切らず、同名の別地域・別階層を残す。
    for (let j = postings[key]; j < postings[key + 1]; j++) {
      const id = postings[j] >>> 8;
      candidates.push({
        ...item(id, true),
        ruleId: ruleId(id, index !== nationalIndex),
      });
    }
  }
  return { length, candidates };
}

/** 原文中の位置は UTF-16 の半開区間。未解釈の残りを後段の地域別判定に渡す。 */
export function parseAddress(input: string, supplement?: Index) {
  const text = normalizeAddressInput(input);
  // 現在の正規化は外側の空白を除き、文字列の長さを変えない。
  const offset = input.length - input.trimStart().length;
  function span(from: number, to: number) {
    if (from === to) return null;
    const start = offset + from,
      end = offset + to;
    return {
      start,
      end,
      raw: input.slice(start, end),
      normalized: text.slice(from, to),
    };
  }
  function skipSpace(pos: number) {
    return text.length - text.slice(pos).trimStart().length;
  }
  const base = longestPlace(text, nationalIndex);
  const other = supplement && longestPlace(text, supplement);
  const { length, candidates } =
    other && other.length > base.length ? other : base;
  if (other && other.length === base.length) {
    // 日本郵便の補助索引と全国索引で同一の市区町村が重なる場合がある。
    const seen = new Set(candidates.map((c) => `${c.level}\0${c.address}`));
    for (const candidate of other.candidates) {
      if (!seen.has(`${candidate.level}\0${candidate.address}`))
        candidates.push(candidate);
    }
  }
  const start = skipSpace(length);
  const town =
    candidates.length > 0 && candidates.every((c) => c.level === "town");
  const end = start + (town ? numberLength(text.slice(start)) : 0);
  return {
    input,
    candidates,
    place: span(0, length),
    number: span(start, end),
    rest: span(skipSpace(end), text.length),
  };
}
