import { normalizeAddressInput } from "../normalize";
import { readVarints } from "../varint";
import { ranges } from "./front-coded";
import { decodeSuffixes } from "./suffixes";
import { fields } from "./suggest-types";

// 直前の住所から現在の階層より上まで戻る。異なる親を持つ行だけID差分を保存する。
export function predictParent(
  id: number,
  level: number,
  levels: Uint8Array,
  parents: Int32Array,
) {
  let parent = id - 1;
  while (parent >= 0 && levels[parent] % fields.length >= level)
    parent = parents[parent];
  return parent;
}

// メタデータの後に階層、文字表、地名の長さの組、組の番号、共通部分を除いた文字が続く。
function decodeNames(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metaEnd = 4 + view.getUint32(0, true);
  if (metaEnd > bytes.length) throw new Error("Invalid address header");
  const read = readVarints(bytes.subarray(4, metaEnd));
  const n = read();
  const units = read();
  const alphabetSize = read();
  const tableSize = read();
  const triplesSize = read();
  const trim = read();
  const aliases = new Map<number, number>();
  for (let i = read(); i > 0; i--) aliases.set(read(), read());
  function displayId(id: number) {
    return aliases.get(id) ?? id;
  }
  const exceptionCount = read();
  const levels = bytes.subarray(metaEnd, metaEnd + n);
  const alphabet = bytes.subarray(metaEnd + n, metaEnd + n + alphabetSize);
  const table = metaEnd + n + alphabetSize;
  const tags = table + triplesSize;
  if (!n || tags + n > bytes.length || units > n * 255 || tableSize > 255)
    throw new Error("Invalid address header");
  const literals = decodeSuffixes(alphabet, bytes.subarray(tags + n));
  const raw = new Uint16Array(units);
  const offsets = new Uint32Array(n + 1);
  const parents = new Int32Array(n);
  const lengths = new Uint8Array(n * fields.length);
  let exception = 0,
    extra = table + 3 * tableSize,
    cursor = 0,
    end = 0;
  for (let i = 0; i < n; i++) {
    // 頻出する長さの組は表を、その他は表の直後を順に読む。
    const tag = bytes[tags + i];
    const p = tag === 255 ? extra : table + 3 * tag;
    if (tag === 255) extra += 3;
    const front = bytes[p],
      back = bytes[p + 1],
      size = bytes[p + 2];
    const start = end;
    for (let j = 0; j < front; j++) raw[end++] = raw[offsets[i - 1] + j];
    for (let j = 0; j < size; j++) raw[end++] = literals.charCodeAt(cursor++);
    for (let j = start - back; j < start; j++) raw[end++] = raw[j];
    offsets[i + 1] = end;
    const level = levels[i] % fields.length;
    const parent =
      levels[i] < fields.length
        ? predictParent(i, level, levels, parents)
        : i - read();
    if (levels[i] >= fields.length) exception++;
    if (
      parent < -1 ||
      parent >= i ||
      levels[i] >= fields.length * 2 ||
      (parent >= 0 && levels[parent] % fields.length >= level) ||
      front + back > (i ? start - offsets[i - 1] : 0) ||
      end - start > 255
    )
      throw new Error("Invalid address row");
    parents[i] = parent;
    const base = i * fields.length;
    for (let j = 0; j < level; j++)
      lengths[base + j] = parent < 0 ? 0 : lengths[parent * fields.length + j];
    lengths[base + level] = end - start;
  }
  if (
    exception !== exceptionCount ||
    extra !== tags ||
    cursor !== literals.length ||
    end !== units
  )
    throw new Error("Invalid address data");

  const cache = new Array<string>(n);
  function addressAt(id: number): string {
    if (id < 0 || id >= n) throw new Error("Invalid address ID");
    const cached = cache[id];
    if (cached !== undefined) return cached;
    let address = parents[id] < 0 ? "" : addressAt(parents[id]);
    for (let i = offsets[id]; i < offsets[id + 1]; i++)
      address += String.fromCharCode(raw[i]);
    cache[id] = address;
    return address;
  }
  return {
    n,
    addressAt,
    displayId,
    offsets,
    parents,
    raw,
    lengths,
    trim,
    read,
  };
}

type Section = { start: number; stop: number; ready: boolean };

// lazy のときは search で指定した範囲だけ postings が完成する。生成時は全件を照合する。
export function decodeAddressIndex(bytes: Uint8Array, { lazy = false } = {}) {
  const {
    n,
    addressAt,
    displayId,
    offsets,
    parents,
    raw,
    lengths,
    trim,
    read,
  } = decodeNames(bytes);

  // 各文字で始まる候補を住所ID順に集める。検索時にその区間だけキー順に安定ソートする。
  const sections = new Map<number, Section>();
  const positions = new Uint32Array(65536);
  let keys = 0,
    count = 0,
    initial = 0;
  while (!read.done()) {
    initial += read();
    const size = read();
    sections.set(initial, { start: keys, stop: keys + size, ready: false });
    positions[initial] = count;
    keys += size;
    count += size + read();
  }
  if (count > n * fields.length || initial > 65535)
    throw new Error("Invalid address counts");
  const postings = new Uint32Array(keys + 1 + count);
  for (const [c, section] of sections) {
    positions[c] += keys + 1;
    postings[section.start] = positions[c];
  }
  postings[keys] = postings.length;
  const last = new Uint8Array(n);
  for (let id = 0; id < n; id++) {
    last[id] = offsets[id + 1] - offsets[id];
    let length = 0;
    for (let v = id; v >= 0; v = parents[v]) {
      let c = raw[offsets[v]];
      // 数字間のハイフンは先頭には来ないので、先頭文字は数字の幅だけを統一する。
      if (c >= 0xff10 && c <= 0xff19) c -= 0xfee0;
      length += offsets[v + 1] - offsets[v];
      let head = length - last[id];
      if (trim) {
        const key = normalizeAddressInput(addressAt(id).slice(-length));
        if (id === v) last[id] = key.length;
        head = key.length - last[id];
        c = key.charCodeAt(0) || 0;
      }
      if (!positions[c]) throw new Error("Invalid address initial");
      postings[positions[c]++] = (id << 8) | head;
    }
  }
  for (const [c, section] of sections)
    if (positions[c] !== postings[section.stop])
      throw new Error("Invalid address interval");
  function keyOf(word: number) {
    const id = word >>> 8;
    const size = (word & 255) + last[id];
    if (!size) return "";
    const address = addressAt(id);
    const key = (trim ? address.trimEnd() : address).slice(-size);
    return /[０-９－‐−ー]/.test(key) ? normalizeAddressInput(key) : key;
  }
  function keyAt(i: number) {
    return keyOf(postings[postings[i]]);
  }
  function prepare(section: Section) {
    if (section.ready) return;
    const { start, stop } = section;
    const rows = [];
    for (let i = postings[start]; i < postings[stop]; i++) {
      const word = postings[i];
      rows.push({ word, key: keyOf(word) });
    }
    rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    let index = start,
      pos = postings[start],
      previous: string | undefined;
    for (const { key, word } of rows) {
      if (key !== previous) {
        if (index >= stop) throw new Error("Invalid address key count");
        postings[index++] = pos;
      }
      previous = key;
      postings[pos++] = word;
    }
    if (index !== stop) throw new Error("Invalid address key count");
    section.ready = true;
  }
  if (!lazy) for (const section of sections.values()) prepare(section);
  const search = ranges((q, upper, lo, hi: number = keys) => {
    if (q) {
      const section = sections.get(q.charCodeAt(0));
      if (!section) return [0, undefined];
      prepare(section);
      lo = Math.max(lo, section.start);
      hi = Math.min(hi, section.stop);
    } else {
      for (const section of sections.values()) prepare(section);
    }
    let first: string | undefined;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const key = keyAt(mid);
      if (key < q || (upper && key.startsWith(q))) lo = mid + 1;
      else {
        hi = mid;
        first = key;
      }
    }
    return [lo, first];
  });
  return { addressAt, displayId, lengths, postings, keyAt, search };
}
