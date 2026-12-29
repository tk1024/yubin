export function readVarints(bytes: Uint8Array) {
  let pos = 0;
  const read = () => {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = bytes[pos++];
      if (byte === undefined || (shift === 28 && byte > 15))
        throw new Error("Invalid unsigned varint");
      value |= (byte & 127) << shift;
      if (byte < 128) return value >>> 0;
    }
    throw new Error("Invalid unsigned varint");
  };
  read.done = () => pos === bytes.length;
  return read;
}
