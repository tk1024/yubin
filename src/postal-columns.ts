import { decodeSuffixes } from "./address/suffixes";
import * as format from "./postal-format";
import { readVarints } from "./varint";

function check(valid: boolean) {
  if (!valid) throw new Error("Invalid postal data");
}

function readLabels(
  alphabet: Uint8Array,
  lengths: Uint8Array,
  encoded: Uint8Array,
) {
  const text = decodeSuffixes(alphabet, encoded);
  const read = readVarints(lengths);
  const labels: string[] = [];
  let start = 0;
  while (!read.done()) {
    const end = start + read();
    labels.push(text.slice(start, end));
    start = end;
  }
  check(start === text.length);
  return labels;
}

function readTowns(data: format.PostalColumns, alphabet: Uint8Array) {
  const { LITERAL_MAX, PREFIX_MAX, SUFFIX_MAX } = format;
  const read = readVarints(data.townEdits);
  const commonId = readVarints(data.commonIds);
  const text = decodeSuffixes(alphabet, data.townText);
  const towns: (string | number)[] = [];
  let start = 0,
    prev = "";
  for (let i = 0; i < data.flags.length; i++) {
    const edit = read();
    if (edit === 0) {
      towns.push(commonId());
      continue;
    }
    let length = (edit - 1) % (LITERAL_MAX + 1);
    const copied = Math.floor((edit - 1) / (LITERAL_MAX + 1));
    let prefix = copied % (PREFIX_MAX + 1);
    let suffix = Math.floor(copied / (PREFIX_MAX + 1));
    check(suffix <= SUFFIX_MAX);
    if (length === LITERAL_MAX) length += read();
    if (prefix === PREFIX_MAX) prefix += read();
    if (suffix === SUFFIX_MAX) suffix += read();
    const end = start + length;
    check(prefix + suffix <= prev.length && end <= text.length);
    prev =
      prev.slice(0, prefix) +
      text.slice(start, end) +
      prev.slice(prev.length - suffix);
    towns.push(prev);
    start = end;
  }
  check(start === text.length && read.done() && commonId.done());
  return towns;
}

// 郵便番号の下5桁、JISコードの下3桁は前の行からの差分で保存する。
function numbers(
  bytes: Uint8Array,
  count: number,
  limit = Infinity,
  delta = false,
) {
  const read = readVarints(bytes);
  const result = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    let value = read();
    if (delta && i > 0) {
      check(value > 0);
      value += result[i - 1];
    }
    check(value < limit);
    result[i] = value;
  }
  check(read.done());
  return result;
}

function parseGroup(data: format.PostalColumns, alphabet: Uint8Array) {
  const n = data.flags.length,
    m = data.codeTypes.length;
  check(n + m > 0 && n + m <= 100000);
  const labels = readLabels(alphabet, data.labelLengths, data.labels);
  function label(id: number) {
    check(id < labels.length);
    return labels[id];
  }
  function cityRefs(bytes: Uint8Array) {
    const read = readVarints(bytes);
    const refs: (string | format.City)[] = [];
    while (!read.done()) {
      const code = read();
      check(code <= 100000);
      refs.push(
        code
          ? String(code - 1).padStart(5, "0")
          : [label(read()), label(read()), label(read())],
      );
    }
    return refs;
  }
  function strings<T>(
    bytes: Uint8Array,
    count: number,
    decode: (value: number) => T,
  ) {
    const read = readVarints(bytes);
    const result = new Array<T>(count);
    for (let i = 0; i < count; i++) result[i] = decode(read());
    check(read.done());
    return result;
  }
  function oldCode(id: number): format.OldCode {
    if (id === format.OLD_PREFIX_3 || id === format.OLD_PREFIX_5) return id;
    return label(id - 2);
  }

  const cities = cityRefs(data.cities);
  const officeCities = cityRefs(data.officeCities);
  const towns = readTowns(data, alphabet);
  check(
    cities.length <= n &&
      officeCities.length <= m &&
      data.flags.every((flag) => flag <= 15) &&
      data.codeTypes.every((type) => type <= 1),
  );
  const standard = {
    codes: numbers(data.codes, n, 100000, true),
    cityIds: numbers(data.cityIds, n, cities.length),
    flags: data.flags,
    cities,
    oldCodes: strings(data.oldCodes, n, oldCode),
    towns,
  };
  const offices = {
    codes: numbers(data.officeCodes, m, 100000, true),
    cityIds: numbers(data.officeCityIds, m, officeCities.length),
    townLengths: numbers(data.townLengths, m),
    nameLengths: numbers(data.nameLengths, m),
    codeTypes: data.codeTypes,
    cities: officeCities,
    oldCodes: strings(data.officeOldCodes, m, oldCode),
    postOffices: strings(data.postOffices, m, label),
  };
  // 読みの位置は通常版で町域を引いたときだけ計算する。
  const readingRows = lazy(() => {
    const rows = new Uint32Array(n);
    let position = cities.length * 2;
    for (let i = 0; i < n; i++)
      if (typeof towns[i] === "string") rows[i] = position++;
    return rows;
  });
  return { standard, offices, readingRows };
}

function lazy<T>(load: () => T) {
  let result: T | undefined;
  return () => (result ??= load());
}

// 索引を一度だけ読み、共通町域・都道府県別の自治体・上2桁別の住所は
// 必要になった時点で元のバイト列から直接復元する。
function openColumns(bytes: Uint8Array) {
  check(bytes.length >= 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let start = 4 + view.getUint32(0, true);
  check(start <= bytes.length);
  const read = readVarints(bytes.subarray(4, start));
  function take() {
    const end = start + read();
    check(end <= bytes.length);
    const column = bytes.subarray(start, end);
    start = end;
    return column;
  }
  function key() {
    const id = read();
    check(id < 100);
    return String(id).padStart(2, "0");
  }
  const alphabet = take();
  check(alphabet.length % 2 === 0 && alphabet.length <= 131072);
  function nameTable() {
    const lengths = take(),
      encoded = take();
    return () => readLabels(alphabet, lengths, encoded);
  }
  const common = lazy(nameTable());
  const regions = new Map<string, () => Map<string, format.City>>();
  for (let count = read(); count > 0; count--) {
    const prefix = key();
    check(!regions.has(prefix));
    const codes = take();
    const names = nameTable();
    regions.set(
      prefix,
      lazy(() => {
        const values = names();
        check(values.length % 2 === 0);
        const suffixes = numbers(codes, values.length / 2, 1000, true);
        const cities = new Map<string, format.City>();
        for (let i = 0; i < suffixes.length; i++) {
          const jis = prefix + String(suffixes[i]).padStart(3, "0");
          cities.set(jis, [jis, values[2 * i], values[2 * i + 1]]);
        }
        return cities;
      }),
    );
  }
  const groups = new Map<string, () => ReturnType<typeof parseGroup>>();
  const columns: format.PostalColumns[] = [];
  for (let count = read(); count > 0; count--) {
    const prefix = key();
    check(!groups.has(prefix));
    const group = {} as format.PostalColumns;
    columns.push(group);
    groups.set(
      prefix,
      lazy(() => parseGroup(group, alphabet)),
    );
  }
  for (const name of format.POSTAL_COLUMNS) {
    for (const group of columns) group[name] = take();
  }
  check(read.done() && start === bytes.length);
  return { common, regions, groups };
}

export type PostalBlocks = ReturnType<typeof createPostalBlocks>;

export function createPostalBlocks(load: () => Uint8Array) {
  const blocks = lazy(() => openColumns(load()));
  function townName(ref: string | number) {
    if (typeof ref === "string") return ref;
    const towns = blocks().common();
    check(ref >= 0 && ref < towns.length);
    return towns[ref];
  }
  function city(jis: string) {
    const result = blocks().regions.get(jis.slice(0, 2))?.().get(jis);
    if (!result) throw new Error("Invalid postal city");
    return result;
  }
  function groupFor(prefix: string) {
    return blocks().groups.get(prefix)?.() ?? null;
  }
  return { groupFor, city, townName, commonTowns: () => blocks().common() };
}
