// 住所と宛名は別々に照合する。法人格や支店名は省略しない。
export function officeKey(name: string) {
  return name.replace(/\s+/g, "");
}

export type OfficeRow = [
  name: string,
  prefecture: string,
  address: string,
  code: string,
  alias?: string,
];
