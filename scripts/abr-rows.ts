import { createReadStream } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { linkColumns, townColumns } from "./abr-columns";
import { parseCsvLine } from "./postal-rows";

export const minimumRows: number = 500_000;
export const master = "mt_town_all.csv";
export const mapping = "abr_post_code.csv";

// 全国CSVを一括展開せず、必要な列だけをヘッダ名で選ぶ。
async function* abrRows<K extends string>(
  dir: string,
  file: string,
  columns: readonly K[],
  valid: (row: Record<K, string>) => boolean,
) {
  const stream = createReadStream(join(dir, file), { encoding: "utf8" });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let lineNo = 0;
  let width = 0;
  let indexes: number[] = [];
  try {
    for await (const line of lines) {
      lineNo++;
      const location = `${file}:${lineNo}`;
      const fields = parseCsvLine(line, location);
      if (lineNo === 1) {
        fields[0] = fields[0].replace(/^\uFEFF/, "");
        width = fields.length;
        indexes = columns.map((name) => fields.indexOf(name));
        if (indexes.includes(-1) || new Set(fields).size !== width)
          throw new Error(`${file}: invalid header`);
        continue;
      }
      if (fields.length !== width)
        throw new Error(`${location}: invalid column count`);
      const row = {} as Record<K, string>;
      columns.forEach((name, i) => {
        row[name] = fields[indexes[i]];
      });
      if (!valid(row)) throw new Error(`${location}: invalid code`);
      yield { row, location };
    }
    if (lineNo < 2) throw new Error(`${file}: no data rows`);
  } finally {
    stream.destroy();
  }
}

// 取得記録には廃止行も含め、生成時に参照する有効行のコードを検証する。
export function townRows(dir: string) {
  return abrRows(
    dir,
    master,
    townColumns,
    (row) =>
      !!row.ablt_date ||
      (/^\d{6}$/.test(row.lg_code) && /^\d{7}$/.test(row.machiaza_id)),
  );
}

export function linkRows(dir: string) {
  return abrRows(
    dir,
    mapping,
    linkColumns,
    (row) =>
      !!row.dlt_date ||
      (/^\d{6}$/.test(row.lg_code) &&
        /^\d{7}$/.test(row.post_code) &&
        (!row.machiaza_id || /^\d{7}$/.test(row.machiaza_id))),
  );
}
