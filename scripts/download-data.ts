import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { readJigyosyo, readKenAll } from "./postal-rows";

const sources = [
  {
    url: "https://www.post.japanpost.jp/service/search/zipcode/download/utf/zip/utf_ken_all.zip",
    file: "utf_ken_all.csv",
    encoding: "utf-8",
    read: readKenAll,
    minimumRows: 100_000,
  },
  {
    url: "https://www.post.japanpost.jp/service/search/zipcode/download/office/zip/jigyosyo.zip",
    file: "JIGYOSYO.CSV",
    encoding: "shift_jis",
    read: readJigyosyo,
    minimumRows: 10_000,
  },
];

export async function downloadPostal(dir: string, fetchZip = fetch) {
  await mkdir(dir, { recursive: true });
  const stage = await mkdtemp(join(dir, ".postal-"));
  try {
    for (const source of sources) {
      let bytes: Uint8Array | undefined;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const response = await fetchZip(source.url, {
            signal: AbortSignal.timeout(120_000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const archive = unzipSync(
            new Uint8Array(await response.arrayBuffer()),
          );
          bytes = archive[source.file];
          if (!bytes) throw new Error("missing from ZIP");
          break;
        } catch (error) {
          if (attempt === 3) throw error;
          console.warn(`${source.file}: retry ${attempt}: ${error}`);
        }
      }
      if (!bytes) throw new Error(`${source.file}: missing from ZIP`);
      const csv = new TextDecoder(source.encoding, { fatal: true }).decode(
        bytes,
      );
      await writeFile(join(stage, source.file), csv);
      let rows = 0;
      for (const _ of source.read(stage)) rows++;
      if (rows < source.minimumRows) {
        throw new Error(`${source.file}: unexpectedly few rows (${rows})`);
      }
      console.log(`${source.file}: ${rows} rows`);
    }
    for (const { file } of sources) {
      await rename(join(stage, file), join(dir, file));
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  downloadPostal(join(__dirname, "..", "raw")).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
