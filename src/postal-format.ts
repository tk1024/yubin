// 標準郵便番号のフラグ列。各行の下位4ビットを使う。
export const MULTI_POSTAL_CODE = 1;
export const KOAZABANCHI = 2;
export const CHOME = 4;
export const MULTI_TOWN = 8;

// 読みは記号表の番号（1〜254）を1バイトで表し、KANA_ENDで終える。
// 表にない文字は、KANA_ESCAPEに続けてUTF-16符号単位を下位バイトから2バイトで保存する。
export const KANA_END = 0;
export const KANA_ESCAPE = 255;

// 旧郵便番号が現行番号の先頭3桁（空白埋め）または先頭5桁なら文字列を省く。
export const OLD_PREFIX_3 = 0;
export const OLD_PREFIX_5 = 1;

export type City = [jis: string, prefecture: string, city: string];
export type OldCode = typeof OLD_PREFIX_3 | typeof OLD_PREFIX_5 | string;

// 共通町域を参照する行は 0。それ以外は直前の非共通町域から残す前後の長さと
// 差し替える文字数を一つの整数にまとめ、上限以上の分を後続の可変長整数にする。
export const LITERAL_MAX = 10;
export const PREFIX_MAX = 4;
export const SUFFIX_MAX = 3;

// 郵便番号の上2桁ごとに区切り、同じ列を全国分まとめて保存する。
// 行数は標準では flags、事業所では codeTypes のバイト数から分かる。
export const POSTAL_COLUMNS = [
  "cities",
  "officeCities",
  "codes",
  "cityIds",
  "flags",
  "oldCodes",
  "officeCodes",
  "officeCityIds",
  "townLengths",
  "nameLengths",
  "codeTypes",
  "officeOldCodes",
  "postOffices",
  "labelLengths",
  "labels",
  "townEdits",
  "commonIds",
  "townText",
] as const;
export type PostalColumns = Record<(typeof POSTAL_COLUMNS)[number], Uint8Array>;
