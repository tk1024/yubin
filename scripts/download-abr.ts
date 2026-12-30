import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { linkRows, mapping, master, minimumRows, townRows } from "./abr-rows";
import { stageFiles } from "./stage-files";

export const townUrl =
  "https://data.address-br.digital.go.jp/mt_town/mt_town_all.csv.zip";

const sources = [
  {
    url: townUrl,
    file: master,
    read: townRows,
  },
  {
    url: "https://www.arcgis.com/sharing/rest/content/items/1098a4f61dab4f52997839d04245132a/data",
    file: mapping,
    read: linkRows,
  },
];

export async function downloadAbr(
  dir: string,
  fetchZip = fetch,
  townOnly = false,
) {
  const selected = townOnly ? sources.slice(0, 1) : sources;
  const files = selected.map((source) => source.file);
  return stageFiles(dir, "abr", files, async (stage) => {
    let town = null;
    for (const { url, file, read } of selected) {
      const response = await fetchZip(url, {
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      const archive = new Uint8Array(await response.arrayBuffer());
      const bytes = unzipSync(archive, {
        filter: (entry) => entry.name === file,
      })[file];
      if (!bytes) throw new Error(`${file}: missing from ZIP`);
      if (!isUtf8(bytes)) throw new Error(`${file}: invalid UTF-8`);
      await writeFile(join(stage, file), bytes);
      let rows = 0;
      for await (const _ of read(stage)) rows++;
      if (rows < minimumRows) {
        throw new Error(`${file}: unexpectedly few rows (${rows})`);
      }
      if (url === townUrl) {
        const modified = Date.parse(
          response.headers.get("Last-Modified") ?? "",
        );
        town = {
          url,
          lastModified: Number.isFinite(modified)
            ? new Date(modified).toISOString()
            : null,
          zipSha256: createHash("sha256").update(archive).digest("hex"),
          csvSha256: createHash("sha256").update(bytes).digest("hex"),
          rows,
        };
      }
      console.log(`${file}: ${rows} rows`);
    }
    if (!town) throw new Error("missing town source");
    return town;
  });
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
