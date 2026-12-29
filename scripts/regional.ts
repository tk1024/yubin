import type { PostalRule as Rule } from "../src/address/condition";
import { normalizeAddressInput as normalize } from "../src/normalize";
import { gridAliases, joAlias } from "./hokkaido";

export type Town = Record<
  "prefecture" | "county" | "city" | "ward" | "town",
  string
> & { koaza?: string; kyotoStreet?: string };

// 中間データと元CSVからの生成で、別表記に必要な列の絞り込みを共有する。
export function regionalDetails(row: Town) {
  const kyotoStreet = row.town && row.city === "京都市" && row.kyotoStreet;
  if (kyotoStreet) return { kyotoStreet, koaza: "" };
  const child = row.koaza;
  const keep =
    row.town &&
    child &&
    (child.startsWith("字") ||
      (row.city === "金沢市" && /^[ァ-ヶ]$/.test(child)));
  return { kyotoStreet: "", koaza: keep ? child : "" };
}

// 逆引きだけで使う表記。元の町名、サジェストの表示名は変更しない。
export class RegionalNames {
  private streets = new Map<string, Set<string>>();
  private children = new Map<string, Set<string>>();

  async *collect(rows: AsyncIterable<Town>) {
    for await (const row of rows) {
      const { koaza, kyotoStreet } = regionalDetails(row);
      const value = kyotoStreet || koaza;
      if (value) {
        const address = normalize(
          row.prefecture + row.county + row.city + row.ward + row.town,
        );
        const map = kyotoStreet ? this.streets : this.children;
        const names = map.get(address) ?? new Set<string>();
        names.add(normalize(value));
        map.set(address, names);
      }
      yield row;
    }
  }

  // 日本郵便の条件と実際の親町域を突き合わせてから表記を追加する。
  aliases(
    region: string,
    town: string,
    rules: Rule[],
    towns: Set<string>,
    add: (alias: string, rows: Rule[]) => void,
  ) {
    const address = region + town;
    // ビルの英字だけは半角の表記でも検索できるようにする。
    if (rules.some(([, condition]) => condition === "地階・階層不明")) {
      const ascii = town.replace(/[Ａ-Ｚａ-ｚ]/g, (c) =>
        String.fromCharCode(c.charCodeAt(0) - 0xfee0),
      );
      if (ascii !== town) add(ascii, rules);
    }
    const parents = [town];
    for (const marker of ["大字", "字"]) {
      const alias = marker + town;
      if (towns.has(region + alias)) {
        add(alias, rules);
        parents.push(alias);
      }
    }

    if (region.startsWith("北海道")) {
      const jo = joAlias(town);
      if (jo && towns.has(region + jo)) add(jo, rules);
      const grids = rules.map(([, condition]) => gridAliases(condition));
      if (grids.every((list) => list.length)) {
        grids.forEach((list, i) => {
          const [code, condition] = rules[i];
          for (const suffix of list) {
            const name = town + suffix;
            add(name, [[code, condition, 1]]);
            if (towns.has(`${region}字${name}`))
              add(`字${name}`, [[code, condition, 1]]);
          }
        });
      }
    }

    if (region.startsWith("京都府京都市")) {
      const streets = this.streets.get(address);
      for (const [code, condition] of rules) {
        // 町字マスターに未収録でも、日本郵便が町域に明記した通り名を利用する。
        const names = condition
          ? normalize(condition).split("、")
          : (streets ?? []);
        for (const street of names) {
          if (
            streets?.has(street) ||
            /通.*(?:上る|下る|[東西南北]入)$/.test(street)
          ) {
            add(street + town, [[code, condition, 1]]);
          }
        }
      }
    }
    for (const parent of parents) {
      const children = this.children.get(region + parent);
      if (!children) continue;
      for (const child of children) {
        const omitted = child.replace(/^字/, "");
        if (!omitted) continue;
        for (const [code, condition] of rules) {
          const kana = region === "石川県金沢市" && /^[ァ-ヶ]$/.test(child);
          if (
            (!condition && kana && rules.length === 1) ||
            (condition &&
              condition !== "その他" &&
              normalize(condition).split("、").includes(omitted))
          ) {
            for (const prefix of parents) {
              add(prefix + child, [[code, condition, 1]]);
              if (omitted !== child)
                add(prefix + omitted, [[code, condition, 1]]);
            }
          }
        }
      }
    }
  }
}
