import { load } from "./__generated__/chunks.cjs";
import { chunkReader } from "./dictionary";
import { createPostalBlocks } from "./parse-chunk";

// 通常版と軽量版で住所辞書だけを共有し、読み仮名と検索結果は各版で管理する。
export const postalBlocks = createPostalBlocks(chunkReader(load));
