import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { linkColumns, townColumns } from "./abr-columns";

const sources = [
  {
    url: "https://data.address-br.digital.go.jp/mt_town/mt_town_all.csv.zip",
    file: "mt_town_all.csv",
    columns: townColumns,
  },
  {
    url: "https://www.arcgis.com/sharing/rest/content/items/1098a4f61dab4f52997839d04245132a/data",
    file: "abr_post_code.csv",
    columns: linkColumns,
  },
];

export async function downloadAbr(
  dir: string,
  fetchZip = fetch,
  townOnly = false,
) {
  const selected = townOnly ? sources.slice(0, 1) : sources;
  await mkdir(dir, { recursive: true });
  const stage = await mkdtemp(join(dir, ".abr-"));
  try {
    for (const { url, file, columns } of selected) {
      const response = await fetchZip(url, {
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      const archive = new Uint8Array(await response.arrayBuffer());
      const bytes = unzipSync(archive, {
        filter: (entry) => entry.name === file,
      })[file];
      if (!bytes) throw new Error(`${file}: missing from ZIP`);
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const lines = /[^\r\n]+/g;
      const header = lines.exec(csv)?.[0].split(",") ?? [];
      if (!columns.every((name) => header.includes(name))) {
        throw new Error(`${file}: invalid CSV header`);
      }
      let rows = 0;
      while (lines.test(csv)) rows++;
      if (rows < 500_000) {
        throw new Error(`${file}: unexpectedly few rows (${rows})`);
      }
      await writeFile(join(stage, file), bytes);
      console.log(`${file}: ${rows} rows`);
    }
    for (const { file } of selected) {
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
  downloadAbr(
    join(__dirname, "..", "raw"),
    fetch,
    process.argv.includes("--town-only"),
  ).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
