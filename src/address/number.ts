// 「号室」「号棟」の「号」を住居番号の末尾と取り違えない。
const building = /^\d+(?:号室|号棟|号館|階|[FfＦｆ])/;
const block = /^(?:\d+丁目)?\d+番地?/;
const lot = /^の?\d+(?:号(?!室|棟|館))?/;
const chome = /^\d+丁目/;
const hyphenated = /^\d+(?:-\d+){0,2}/;

/** 辞書で町名を照合した後の正規化済み文字列から、番地に当たる長さを返す。 */
export function numberLength(text: string): number {
  const explicit = block.exec(text)?.[0];
  const prefix = explicit ?? chome.exec(text)?.[0] ?? "";
  const tail = text.slice(prefix.length);
  if (building.test(tail)) return prefix.length;

  const digits = (explicit ? lot : hyphenated).exec(tail)?.[0] ?? "";
  const length = prefix.length + digits.length;
  const rest = text.slice(length);
  if (building.test(rest)) return length;
  // 不完全な区切りや重複した単位、地域固有の条・線は別途解釈する。
  if (/^(?:[\d.／/－‐−ー-]|丁目|番|の|号|条|線|階|棟|館|[FfＦｆ])/.test(rest))
    return 0;
  return length;
}
