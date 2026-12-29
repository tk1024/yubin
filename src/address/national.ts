import { load } from "../__generated__/address.cjs";
import { createAddressSearch } from "./search";

// サジェストと住所解析で同じ展開済み辞書を使う。
export const nationalIndex = createAddressSearch(load);
