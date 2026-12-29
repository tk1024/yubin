import { singleByteLimit } from "../src/address/suffixes";

export function packSuffixes(text: string) {
  // 住所の長さと同じUTF-16符号単位で数え、同じ頻度なら符号順に並べる。
  const frequencies = new Uint32Array(65536);
  const units: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (frequencies[unit]++ === 0) units.push(unit);
  }
  units.sort((a, b) => frequencies[b] - frequencies[a] || a - b);
  const alphabet = new Uint8Array(units.length * 2);
  const view = new DataView(alphabet.buffer);
  const ids = new Uint16Array(65536);
  units.forEach((unit, id) => {
    view.setUint16(id * 2, unit, true);
    ids[unit] = id;
  });

  const limit = singleByteLimit(units.length);
  const suffixes = new Uint8Array(text.length * 2);
  let pos = 0;
  for (let i = 0; i < text.length; i++) {
    const id = ids[text.charCodeAt(i)];
    if (id < limit) suffixes[pos++] = id;
    else {
      const delta = id - limit;
      suffixes[pos++] = limit + (delta >>> 8);
      suffixes[pos++] = delta & 255;
    }
  }
  return { alphabet, suffixes: suffixes.subarray(0, pos) };
}
