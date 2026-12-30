import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { readTowns } from "./address-data";
import { downloadAbr, townUrl } from "./download-abr";
import { regionalDetails, type Town } from "./regional";
import { stageFiles } from "./stage-files";

const root = join(__dirname, "../snapshots");
const file = "towns.jsonl.br";
const manifest = "towns.json";
const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export async function packTowns(rows: AsyncIterable<Town> | Iterable<Town>) {
  // 最初に現れた順が候補の表示順になる。丁目や住居表示の違いだけなら1行にまとめる。
  const lines = new Set<string>();
  for await (const row of rows) {
    const { koaza, kyotoStreet } = regionalDetails(row);
    lines.add(
      JSON.stringify([
        row.prefecture,
        row.county,
        row.city,
        row.ward,
        row.town,
        koaza,
        kyotoStreet,
      ]),
    );
  }
  if (!lines.size) throw new Error("empty town snapshot");
  const bytes = brotliCompressSync([...lines].join("\n"), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 6 },
  });
  return { bytes, records: lines.size, sha256: sha256(bytes) };
}

export async function* readTownSnapshot(dir = root) {
  const meta = JSON.parse(await readFile(join(dir, manifest), "utf8"));
  const bytes = await readFile(join(dir, file));
  if (meta.url !== townUrl || meta.sha256 !== sha256(bytes))
    throw new Error("town snapshot source or SHA-256 mismatch");
  const lines = brotliDecompressSync(bytes, {
    maxOutputLength: 128 * 1024 * 1024,
  })
    .toString("utf8")
    .split("\n");
  if (lines.length !== meta.records)
    throw new Error("town snapshot count mismatch");
  for (const line of lines) {
    const fields = JSON.parse(line);
    if (
      !Array.isArray(fields) ||
      fields.length !== 7 ||
      fields.some((v) => typeof v !== "string")
    )
      throw new Error("invalid town snapshot row");
    const [prefecture, county, city, ward, town, koaza, kyotoStreet] = fields;
    yield { prefecture, county, city, ward, town, koaza, kyotoStreet } as Town;
  }
}

export function writeTownSnapshot(
  dir: string,
  bytes: Uint8Array,
  meta: string,
) {
  return stageFiles(dir, "towns", [file, manifest], async (stage) => {
    await writeFile(join(stage, file), bytes);
    await writeFile(join(stage, manifest), meta);
  });
}

async function update() {
  const temp = await mkdtemp(join(tmpdir(), "yubin-towns-"));
  try {
    const source = await downloadAbr(temp, fetch, true);
    if (!source.lastModified) throw new Error("Missing town Last-Modified");
    const { bytes, records, sha256 } = await packTowns(readTowns(temp));
    const meta = `${JSON.stringify({ ...source, records, sha256 }, null, 2)}\n`;
    await writeTownSnapshot(root, bytes, meta);
    console.log(meta);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  update().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
