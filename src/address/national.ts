import { dictionary } from "../__generated__/suggest.cjs";
import { base64ToBytes } from "../base64";
import { createAddressSearch } from "./search";

// サジェストと住所解析で同じ展開済み辞書を使う。
export const nationalIndex = createAddressSearch(() =>
  base64ToBytes(dictionary),
);
