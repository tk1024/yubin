import { normalizeAddressInput } from "../normalize";

/** ビル名の後ろ全体が階の指定なら、照合用の条件を返す。階の有無はビルごとに確認する。 */
export function floorCondition(text: string): string | undefined {
  let value = normalizeAddressInput(text);
  if (
    (value.startsWith("（") && value.endsWith("）")) ||
    (value.startsWith("(") && value.endsWith(")"))
  ) {
    value = value.slice(1, -1).trim();
  }

  // 階数の省略と、明示された「階層不明」は区別する。
  if (
    /^(?:地階|階層不明|地階・階層不明)$/.test(value) ||
    /^(?:地下|[BbＢｂ])[1-9]\d*[階FfＦｆ]$/.test(value)
  ) {
    return "地階・階層不明";
  }

  const floor = /^([1-9]\d*)[階FfＦｆ]$/.exec(value);
  return floor ? `${floor[1]}階` : undefined;
}
