import assert from "node:assert/strict";
import type { OfficeRow } from "../src/address/office-key";
import {
  createKanaReader,
  KANA_CHOICES,
  kanaColumn,
  kanaWords,
} from "../src/kana";
import type { PostalBlocks } from "../src/postal-columns";
import { KANA_END, KANA_ESCAPE } from "../src/postal-format";
import { writeVarint } from "./varint";
import { packChunks } from "./write-dictionary";

type Pair = [word: string, reading: string];
type Group = { key: string; pairs: Pair[] };
type Choice = [reading: string, cost: number];
type Model = Map<string, Choice[]>;
type Chunks = Record<string, Uint8Array>;

// 読みは記号番号を1文字1バイトのまま扱う。エスケープ中の0は行末ではない。
function splitRows(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString("latin1");
  const rows: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === KANA_ESCAPE) i += 2;
    else if (bytes[i] === KANA_END) {
      rows.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (start !== bytes.length) throw new Error("Invalid postal reading");
  return rows;
}

// 1文字に対応する読みを0〜6記号から選ぶ。動的計画法の対象を小さい行に絞り、
// 長い行やエスケープを含む行は記号列をそのまま残す。
const MAX_PART = 6;
const MAX_WORD = 64;
const MAX_READING = 128;
function createAligner() {
  const cells = (MAX_WORD + 1) * (MAX_READING + 1);
  const costs = new Float64Array(cells);
  const lengths = new Uint8Array(cells);
  return (word: string, reading: string, model: Model, miss: number[]) => {
    const n = word.length,
      m = reading.length;
    if (
      !n ||
      n > MAX_WORD ||
      m > MAX_READING ||
      m > MAX_PART * n ||
      reading.includes(String.fromCharCode(KANA_ESCAPE))
    )
      return;
    const stride = m + 1;
    costs.fill(Infinity, 0, (n + 1) * stride);
    costs[0] = 0;
    for (let i = 0; i < n; i++) {
      const choices = model.get(word[i]) ?? [];
      for (
        let j = Math.max(0, m - (n - i) * MAX_PART);
        j <= Math.min(i * MAX_PART, m);
        j++
      ) {
        // (i,j)は表記をi文字、読みをj記号使い終えた位置。
        const here = i * stride + j;
        const cost = costs[here];
        const next = here + stride;
        for (let k = 0; k <= MAX_PART && k + j <= m; k++) {
          if (cost + miss[k] < costs[next + k]) {
            costs[next + k] = cost + miss[k];
            lengths[next + k] = k;
          }
        }
        for (const [part, weight] of choices) {
          const end = next + part.length;
          if (
            j + part.length <= m &&
            cost + weight < costs[end] &&
            reading.startsWith(part, j)
          ) {
            costs[end] = cost + weight;
            lengths[end] = part.length;
          }
        }
      }
    }
    const parts: string[] = [];
    let end = m;
    for (let i = n; i > 0; i--) {
      const length = lengths[i * stride + end];
      parts[i - 1] = reading.slice(end - length, end);
      end -= length;
    }
    return parts;
  };
}

// 未知の読みの長さ（0〜6記号）ごとの推定コスト。初回は1〜2記号を優先し、
// 2回目からは前回の出現頻度が高い候補を使う方が安くなるようにする。
const INITIAL = [8, 3.2, 3.5, 5, 7, 10, 14];
const UNKNOWN = [15, 8, 10, 13, 16, 19, 22];

const PASSES = 5;
function train(
  groups: Group[],
  align: ReturnType<typeof createAligner>,
  model: Model,
) {
  for (let pass = 0; pass < PASSES; pass++) {
    const counts = new Map<string, Map<string, number>>();
    for (const { pairs } of groups) {
      for (const [word, reading] of pairs) {
        const parts = align(word, reading, model, pass ? UNKNOWN : INITIAL);
        if (!parts) continue;
        for (let i = 0; i < word.length; i++) {
          const readings = counts.get(word[i]) ?? new Map();
          readings.set(parts[i], (readings.get(parts[i]) ?? 0) + 1);
          counts.set(word[i], readings);
        }
      }
    }
    model.clear();
    for (const [char, readings] of counts) {
      let total = 1;
      for (const count of readings.values()) total += count;
      const choices = [...readings]
        .filter(([, n]) => n > 1 || pass === PASSES - 1)
        .sort((a, b) => b[1] - a[1])
        .slice(0, KANA_CHOICES)
        .map(([part, count]): Choice => [part, Math.log2(total / count)]);
      model.set(char, choices);
    }
  }
  return model;
}

// 地名で学んだ読みを事業所名の初期候補にする。半角・小書きの変換は候補にのみ
// 適用し、元の読みと一致しない場合は別候補または記号列を保存する。
function officeSeed(towns: Model, alphabet: string) {
  const half = new Map<string, string>();
  for (let unit = 0xff61; unit <= 0xff9f; unit++) {
    for (const mark of ["", "ﾞ", "ﾟ"]) {
      const text = String.fromCharCode(unit) + mark;
      half.set(text.normalize("NFKC"), text);
    }
  }
  const symbols = Array.from({ length: alphabet.length }, (_, i) => {
    const kana = alphabet[i];
    const large =
      "アイウエオヤユヨツワ"["ァィゥェォャュョッヮ".indexOf(kana)] ?? kana;
    const text = (half.get(large) ?? large).replace(/ｰ/g, "-");
    return text
      .split("")
      .map((c) => String.fromCharCode(alphabet.indexOf(c) + 1))
      .join("");
  });
  const seed: Model = new Map();
  for (const [char, choices] of towns) {
    const converted: Choice[] = [];
    for (const [part, cost] of choices) {
      const value = [...part].map((c) => symbols[c.charCodeAt(0) - 1]).join("");
      if (value.length <= MAX_PART && !value.includes("\0"))
        converted.push([value, cost]);
    }
    seed.set(char, converted);
  }
  return seed;
}

function encode(groups: Group[], kind: "t" | "o", chunks: Chunks, seed: Model) {
  const align = createAligner();
  const model = train(groups, align, seed);
  const ids = new Uint16Array(65536);
  const chars: number[] = [],
    sizes: number[] = [],
    values: string[] = [];
  let previous = 0;
  const entries = [...model].sort(
    ([a], [b]) => a.charCodeAt(0) - b.charCodeAt(0),
  );
  for (const [char, options] of entries) {
    const unit = char.charCodeAt(0);
    writeVarint(chars, unit - previous);
    previous = unit;
    const packed = options.map(([part]) => `${part}\0`).join("");
    ids[unit] = sizes.length;
    sizes.push(packed.length);
    values.push(packed);
  }
  chunks[`${kind}chars`] = Uint8Array.from(chars);
  chunks[`${kind}sizes`] = Uint8Array.from(sizes);
  chunks[`${kind}values`] = Buffer.from(values.join(""), "latin1");

  for (const { key, pairs } of groups) {
    const lengths: number[] = [],
      literals: string[] = [];
    const columns: number[][] = [];
    for (const [word, reading] of pairs) {
      const parts = align(word, reading, model, UNKNOWN);
      // 0は予測する行、それ以外は記号列の長さ+1。空の読みも区別できる。
      writeVarint(lengths, parts ? 0 : reading.length + 1);
      if (!parts) {
        literals.push(reading);
        continue;
      }
      for (let i = 0; i < word.length; i++) {
        const options = model.get(word[i]) ?? [];
        let rank = options.findIndex(([part]) => part === parts[i]);
        if (rank === -1) {
          rank = KANA_CHOICES + parts[i].length;
          literals.push(parts[i]);
        }
        const column = kanaColumn(word, i, ids[word.charCodeAt(i)]);
        columns[column] ??= [];
        columns[column].push(rank);
      }
    }
    chunks[`l${key}`] = Uint8Array.from(lengths);
    chunks[`x${key}`] = Buffer.from(literals.join(""), "latin1");
    chunks[`r${key}`] = Uint8Array.from(columns.flat());
  }
  return model;
}

export function packKana(
  kana: Chunks,
  blocks: PostalBlocks,
  lookup: (size: number, code: string) => OfficeRow,
): Uint8Array {
  const towns: Group[] = [],
    offices: Group[] = [];
  for (const [key, bytes] of Object.entries(kana)) {
    if (key === "alphabet") continue;
    const rows = splitRows(bytes);
    const words = kanaWords(blocks, key, lookup);
    if (words.length !== rows.length) throw new Error("Invalid kana row count");
    const groups = key.startsWith("o") ? offices : towns;
    groups.push({ key, pairs: words.map((word, i) => [word, rows[i]]) });
  }
  const chunks: Chunks = { alphabet: kana.alphabet };
  const model = encode(towns, "t", chunks, new Map());
  const alphabet: string = JSON.parse(
    Buffer.from(kana.alphabet).toString("utf16le"),
  );
  encode(offices, "o", chunks, officeSeed(model, alphabet));
  // 地域をまたいで長さ・順位・例外の列をまとめ、辞書全体の圧縮に渡す。
  const keys = Object.keys(chunks).sort();
  const packed = packChunks(
    Object.fromEntries(keys.map((key) => [key, chunks[key]])),
  );
  // 表記と読みの分割を誤っても、保存する読みは元の辞書と常に一致させる。
  const read = createKanaReader(() => packed, blocks, lookup);
  for (const [key, bytes] of Object.entries(kana)) {
    const restored = read(key);
    assert(restored && Buffer.compare(restored, bytes) === 0, key);
  }
  return packed;
}
