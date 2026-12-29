import { deflateSync, strToU8 } from "fflate";
import { type OfficeRow, officeKey } from "../src/address/office-key";
import { joAlias } from "./hokkaido";
import { readJigyosyo } from "./postal-rows";

// 事業所名の長さごとに圧縮し、照合に必要な部分だけを展開する。
export function officeData(dir: string) {
  const groups = new Map<number, OfficeRow[]>();
  for (const {
    companyName,
    prefecture,
    city,
    town,
    streetAddress,
    postalCode,
  } of readJigyosyo(dir)) {
    const size = officeKey(companyName).length;
    if (!size || !city)
      throw new Error(`Missing office name or municipality: ${postalCode}`);
    const rows = groups.get(size) ?? [];
    const row: OfficeRow = [
      companyName,
      prefecture,
      city + town + streetAddress,
      postalCode,
    ];
    const alias = prefecture === "北海道" ? joAlias(town) : undefined;
    if (alias) row.push(city + alias + streetAddress);
    rows.push(row);
    groups.set(size, rows);
  }
  const chunks: Record<number, string> = {};
  for (const [size, rows] of groups)
    chunks[size] = Buffer.from(
      deflateSync(strToU8(JSON.stringify(rows))),
    ).toString("base64");
  return chunks;
}
