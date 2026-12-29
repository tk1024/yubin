import { deepStrictEqual } from "node:assert";
import { unzipSync, Zip, ZipPassThrough } from "fflate";

// 元データを一度だけ push して CRC と展開後サイズを fflate に計算させる。
class DeflatedMember extends ZipPassThrough {
  constructor(
    name: string,
    private readonly compressed: Uint8Array<ArrayBuffer>,
  ) {
    super(name);
    this.compression = 8;
    this.mtime = new Date(2000, 0, 1);
  }

  protected override process() {
    this.ondata(null, this.compressed, true);
  }
}

export async function compressIndex(
  bytes: Uint8Array,
  compress: (raw: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const entries = Object.entries(unzipSync(bytes));
  // ワーカーへの転送用にはコピーを渡し、照合用の元データを残す。
  const compressed = await Promise.all(
    entries.map(([, raw]) => compress(raw.slice())),
  );
  const parts: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(chunk);
  });
  // 圧縮の完了順に依存せず、全国・補助ともに同じ順序で組み立て直す。
  for (const [i, [name, raw]] of entries.entries()) {
    const file = new DeflatedMember(name, new Uint8Array(compressed[i]));
    zip.add(file);
    file.push(raw, true);
  }
  zip.end();
  const result = Buffer.concat(parts);
  deepStrictEqual(Object.entries(unzipSync(result)), entries);
  return result.length < bytes.length ? result : bytes;
}
