// 辞書ごとに必要になるまでファイルを開かない。各チャンクの圧縮データはコピーしない。
export function chunkReader(load: () => Uint8Array) {
  let chunks: Map<string, Uint8Array> | undefined;
  return (key: string) => {
    if (!chunks) {
      const bytes = load();
      const end = bytes.indexOf(10);
      if (end < 0) throw new Error("Missing dictionary index");
      const index: [string, number][] = JSON.parse(
        new TextDecoder().decode(bytes.subarray(0, end)),
      );
      const map = new Map<string, Uint8Array>();
      let start = end + 1;
      for (const [name, size] of index) {
        map.set(name, bytes.subarray(start, start + size));
        start += size;
      }
      if (start !== bytes.length) throw new Error("Dictionary length mismatch");
      chunks = map;
    }
    return chunks.get(key);
  };
}
