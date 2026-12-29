// 非負の32ビット整数を下位7ビットずつ書き出す。
export function writeVarint(out: number[], value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
    throw new RangeError("Invalid unsigned varint");
  while (value >= 128) {
    out.push((value & 127) | 128);
    value >>>= 7;
  }
  out.push(value);
}
