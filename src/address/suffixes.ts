// 先頭の n 個は1バイト、残りは先頭バイト n〜255 と次の1バイトで表す。
// n + (256 - n) * 256 個まで表現できる。通常は頻度上位240個を短くする。
export function singleByteLimit(size: number) {
  return Math.min(240, Math.floor((65536 - size) / 255));
}

export function decodeSuffixes(alphabet: Uint8Array, suffixes: Uint8Array) {
  const size = alphabet.length / 2;
  if (!Number.isInteger(size) || size > 65536)
    throw new Error("Invalid suffix alphabet");
  const limit = singleByteLimit(size);
  const units = new DataView(
    alphabet.buffer,
    alphabet.byteOffset,
    alphabet.length,
  );
  // UTF-16符号単位をそのまま戻す。長い文字列は引数の上限を超えないよう分割する。
  const block = new Array<number>(8192);
  let text = "",
    count = 0;
  for (let i = 0; i < suffixes.length; i++) {
    const first = suffixes[i];
    let id = first;
    if (first >= limit) {
      if (++i >= suffixes.length) throw new Error("Truncated suffix ID");
      id = limit + ((first - limit) << 8) + suffixes[i];
    }
    if (id >= size) throw new Error("Invalid suffix ID");
    block[count++] = units.getUint16(id * 2, true);
    if (count === block.length) {
      text += String.fromCharCode(...block);
      count = 0;
    }
  }
  return text + String.fromCharCode(...block.slice(0, count));
}
