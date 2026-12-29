import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { linkColumns, townColumns } from "./abr-columns";
import { parseCsvLine, readJigyosyo, readKenAll } from "./postal-rows";

const master = "mt_town_all.csv";
const mapping = "abr_post_code.csv";

// 全国CSVを一括展開せず、必要な列だけをヘッダ名で選ぶ。
async function* abrRows<K extends string>(
  dir: string,
  file: string,
  columns: readonly K[],
) {
  const stream = createReadStream(join(dir, file), { encoding: "utf8" });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let lineNo = 0;
  let width = 0;
  let indexes: number[] = [];
  try {
    for await (const line of lines) {
      lineNo++;
      const fields = parseCsvLine(line);
      if (lineNo === 1) {
        fields[0] = fields[0].replace(/^\uFEFF/, "");
        width = fields.length;
        indexes = columns.map((name) => fields.indexOf(name));
        if (indexes.includes(-1) || new Set(fields).size !== width)
          throw new Error(`${file}: invalid header`);
        continue;
      }
      if (fields.length !== width)
        throw new Error(`${file}:${lineNo}: invalid column count`);
      const row = {} as Record<K, string>;
      columns.forEach((name, i) => {
        row[name] = fields[indexes[i]];
      });
      yield { row, location: `${file}:${lineNo}` };
    }
    if (lineNo < 2) throw new Error(`${file}: empty data`);
  } finally {
    stream.destroy();
  }
}

export async function* readTowns(dir: string) {
  for await (const { row, location } of abrRows(dir, master, townColumns)) {
    if (row.ablt_date) continue;
    if (!/^\d{6}$/.test(row.lg_code) || !/^\d{7}$/.test(row.machiaza_id))
      throw new Error(`${location}: invalid code`);
    const street = row.koaza_aka_code === "2";
    yield {
      source: "town",
      lgCode: row.lg_code,
      machiazaId: row.machiaza_id,
      prefecture: row.pref,
      county: row.county,
      city: row.city,
      ward: row.ward,
      town: row.oaza_cho,
      chome: row.chome,
      koaza: street ? "" : row.koaza,
      kyotoStreet: street ? row.koaza : "",
      district: row.machiaza_dist,
      residentialFlag: row.rsdt_addr_flg,
    };
  }
}

async function* records(dir: string) {
  const standard = new Set<string>();
  for (const row of readKenAll(dir)) {
    standard.add(row.jisCode + row.postalCode);
    yield row;
  }
  yield* readJigyosyo(dir);

  // 町字IDは自治体内でのみ一意。変換表と町字マスターは更新日が異なる。
  const links = new Map<string, string[]>();
  for await (const { row, location } of abrRows(dir, mapping, linkColumns)) {
    if (row.dlt_date) continue;
    if (
      !/^\d{6}$/.test(row.lg_code) ||
      !/^\d{7}$/.test(row.post_code) ||
      (row.machiaza_id && !/^\d{7}$/.test(row.machiaza_id))
    )
      throw new Error(`${location}: invalid code`);
    if (
      !row.machiaza_id ||
      !standard.has(row.lg_code.slice(0, 5) + row.post_code)
    ) {
      yield {
        source: "unmatched",
        reason: !row.machiaza_id ? "missingId" : "missingPostalCode",
        lgCode: row.lg_code,
        machiazaId: row.machiaza_id,
        postalCodes: [row.post_code],
        location,
      };
      continue;
    }
    const key = row.lg_code + row.machiaza_id;
    const codes = links.get(key);
    if (!codes) links.set(key, [row.post_code]);
    else if (!codes.includes(row.post_code)) codes.push(row.post_code);
  }

  // 同じIDの住居表示実施・未実施の行を両方残す。
  const matched = new Set<string>();
  for await (const town of readTowns(dir)) {
    const key = town.lgCode + town.machiazaId;
    const codes = links.get(key);
    if (codes) matched.add(key);
    yield { ...town, postalCodes: codes ?? [] };
  }
  for (const [key, codes] of links) {
    if (!matched.has(key))
      yield {
        source: "unmatched",
        reason: "missingTown",
        lgCode: key.slice(0, 6),
        machiazaId: key.slice(6),
        postalCodes: codes,
      };
  }
}

async function* serialize(dir: string) {
  const counts: Record<string, number> = {};
  for await (const row of records(dir)) {
    const kind = row.source;
    counts[kind] = (counts[kind] ?? 0) + 1;
    yield `${JSON.stringify(row)}\n`;
  }
  const sources = [];
  for (const file of ["utf_ken_all.csv", "JIGYOSYO.CSV", master, mapping]) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(join(dir, file)))
      hash.update(chunk);
    sources.push({ file, sha256: hash.digest("hex") });
  }
  yield `${JSON.stringify({ source: "manifest", counts, sources })}\n`;
}

export async function buildAddressData(dir: string, output: string) {
  const temp = `${output}.${process.pid}.tmp`;
  try {
    await pipeline(serialize(dir), createWriteStream(temp));
    await rename(temp, output);
  } finally {
    await rm(temp, { force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dir = join(__dirname, "..", "raw");
  const output = join(dir, "addresses.jsonl");
  buildAddressData(dir, output)
    .then(() => console.log(output))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
