// 標準郵便番号のフラグ列。各行の下位4ビットを使う。
export const MULTI_POSTAL_CODE = 1;
export const KOAZABANCHI = 2;
export const CHOME = 4;
export const MULTI_TOWN = 8;

// 読みの記号表には1〜254を割り当てる。原文はUTF-16符号単位を2バイトで保存する。
export const KANA_END = 0;
export const KANA_ESCAPE = 255;

// 旧郵便番号が現行番号の先頭3桁（空白埋め）または先頭5桁なら文字列を省く。
export const OLD_PREFIX_3 = 0;
export const OLD_PREFIX_5 = 1;

export type City = [jis: string, prefecture: string, city: string];
export type OldCode = typeof OLD_PREFIX_3 | typeof OLD_PREFIX_5 | string;
export type PostalText = [
  cities: (string | City)[],
  oldCodes: OldCode[],
  towns: (string | number)[],
  officeCities: (string | City)[],
  officeOldCodes: OldCode[],
  postOffices: string[],
];
