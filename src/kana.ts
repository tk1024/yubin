import type { OfficeRow } from "./address/office-key";
import { chunkReader } from "./dictionary";
import type { createPostalBlocks } from "./parse-chunk";
import { KANA_END } from "./postal-format";
import { readVarints } from "./varint";

type Blocks = ReturnType<typeof createPostalBlocks>;
type Lookup = (size: number, code: string) => OfficeRow;

// 読みの行順は順引き辞書で決まる。標準の住所だけを引くときは社名を参照しない。
export function kanaWords(blocks: Blocks, key: string, office: Lookup) {
  if (key === "common") return blocks.commonTowns();
  const prefix = key.slice(1);
  const group = blocks.groupFor(prefix);
  if (!group) throw new Error(`Missing postal group: ${key}`);
  const { standard, offices } = group;
  if (key.startsWith("o")) {
    return Array.from(
      offices.codes,
      (suffix, i) =>
        office(
          offices.nameLengths[i],
          prefix + String(suffix).padStart(5, "0"),
        )[0],
    );
  }
  const words: string[] = [];
  for (const ref of standard.cities) {
    const [, prefecture, city] =
      typeof ref === "string" ? blocks.city(ref) : ref;
    words.push(prefecture, city);
  }
  for (const town of standard.towns)
    if (typeof town === "string") words.push(town);
  return words;
}

// 同じ字でも「田中」の田と「山田」の田では読みの偏りが異なる。
// 文字順に、さらに語頭・語末・語中に分けて候補の順位を並べる。
export function kanaColumn(word: string, i: number, id: number) {
  return id * 3 + (i === 0 ? 0 : i === word.length - 1 ? 1 : 2);
}

export const KANA_CHOICES = 8;

type RequiredChunk = (key: string) => Uint8Array;

// t（地名）とo（社名）は別の候補表を持つ。charsはUTF-16符号単位の差分、
// sizesは各文字の候補列のバイト数、valuesは0で区切った読みの記号列。
function readModel(get: RequiredChunk, kind: string) {
  const next = readVarints(get(`${kind}chars`));
  const sizes = get(`${kind}sizes`);
  const values = get(`${kind}values`);
  const ids = new Uint16Array(65536);
  const starts = new Uint32Array(sizes.length + 1);
  let unit = 0;
  for (let i = 0; i < sizes.length; i++) {
    const delta = next();
    unit += delta;
    if (unit >= ids.length || (i > 0 && delta === 0))
      throw new Error("Invalid kana character");
    ids[unit] = i;
    starts[i + 1] = starts[i] + sizes[i];
  }
  if (!next.done() || starts[sizes.length] !== values.length)
    throw new Error("Invalid kana model");

  return (
    words: string[],
    lengths: number[],
    ranks: Uint8Array,
    literals: Uint8Array,
  ) => {
    if (words.length !== lengths.length)
      throw new Error("Invalid kana row count");
    // 順引き辞書の出現回数から各列の開始位置を求め、位置表の保存を省く。
    const cursor = new Uint32Array(sizes.length * 3);
    for (let j = 0; j < words.length; j++) {
      if (lengths[j]) continue;
      const word = words[j];
      for (let i = 0; i < word.length; i++)
        cursor[kanaColumn(word, i, ids[word.charCodeAt(i)])]++;
    }
    let total = 0;
    for (let i = 0; i < cursor.length; i++) {
      const count = cursor[i];
      cursor[i] = total;
      total += count;
    }
    if (total !== ranks.length) throw new Error("Invalid kana ranks");

    const out: number[] = [];
    let pos = 0;
    function copy(length: number) {
      if (pos + length > literals.length)
        throw new Error("Truncated kana literal");
      for (let i = 0; i < length; i++) out.push(literals[pos++]);
    }
    for (let j = 0; j < words.length; j++) {
      if (lengths[j]) {
        copy(lengths[j] - 1);
      } else {
        const word = words[j];
        for (let i = 0; i < word.length; i++) {
          const id = ids[word.charCodeAt(i)];
          const column = kanaColumn(word, i, id);
          let rank = ranks[cursor[column]++];
          if (rank >= KANA_CHOICES) {
            copy(rank - KANA_CHOICES);
            continue;
          }
          let start = starts[id];
          const end = starts[id + 1];
          while (start < end && rank) {
            if (values[start++] === KANA_END) rank--;
          }
          while (start < end && values[start] !== KANA_END)
            out.push(values[start++]);
          if (start >= end) throw new Error("Invalid kana choice");
        }
      }
      out.push(KANA_END);
    }
    if (pos !== literals.length) throw new Error("Unused kana literals");
    return Uint8Array.from(out);
  };
}

export function createKanaReader(
  load: () => Uint8Array,
  blocks: Blocks,
  lookup: Lookup,
) {
  const chunk = chunkReader(load);
  const cache = new Map<string, Uint8Array>();
  const models = new Map<string, ReturnType<typeof readModel>>();
  function get(key: string) {
    const bytes = chunk(key);
    if (!bytes) throw new Error(`Missing kana data: ${key}`);
    return bytes;
  }
  function decode(key: string) {
    const kind = key.startsWith("o") ? "o" : "t";
    let model = models.get(kind);
    if (!model) {
      model = readModel(get, kind);
      models.set(kind, model);
    }
    // lが0の行は各文字の順位rから復元し、候補にない部分だけをxから読む。
    // lが正ならxから行全体をそのまま（l-1バイト）取り出す。
    const next = readVarints(get(`l${key}`));
    const lengths: number[] = [];
    while (!next.done()) lengths.push(next());
    const words = kanaWords(blocks, key, lookup);
    return model(words, lengths, get(`r${key}`), get(`x${key}`));
  }
  return (key: string) => {
    if (key === "alphabet") return chunk(key);
    const cached = cache.get(key);
    if (cached) return cached;
    if (!chunk(`l${key}`)) return;
    const bytes = decode(key);
    cache.set(key, bytes);
    return bytes;
  };
}
