import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const feedUrl =
  "https://dataset.address-br.digital.go.jp/api/feed/dcat-us/1.1.json";
type Catalog = {
  dataset: {
    description?: string;
    distribution?: { accessURL: string }[];
  }[];
};
type Snapshot = { url: string; lastModified: string };

function timestamp(value: string | undefined) {
  if (typeof value === "string") {
    const time = Date.parse(value);
    if (Number.isFinite(time) && new Date(time).toISOString() === value)
      return time;
  }
  throw new Error("町字マスターの最終更新日が不正です");
}

export function checkTownUpdate(snapshot: Snapshot, feed: Catalog) {
  const current = timestamp(snapshot.lastModified);
  const entries = feed.dataset.filter((item) =>
    item.distribution?.some(({ accessURL }) => accessURL === snapshot.url),
  );
  if (!snapshot.url || entries.length !== 1)
    throw new Error("全国町字マスターの配布URLを一意に特定できません");

  // modified はカタログ自体の更新日時。ZIPの更新日時は説明欄に記載される。
  const latest = entries[0].description?.match(/^最終更新日:\s*(\S+)\s*$/)?.[1];
  const remote = timestamp(latest);
  if (remote < current)
    throw new Error("町字マスターの最終更新日が後退しています");
  return { updated: remote > current, latest: new Date(remote).toISOString() };
}

async function main() {
  const snapshot = JSON.parse(
    readFileSync(new URL("../snapshots/towns.json", import.meta.url), "utf8"),
  );
  const response = await fetch(feedUrl, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`ABR catalog: HTTP ${response.status}`);
  const { updated, latest } = checkTownUpdate(
    snapshot,
    (await response.json()) as Catalog,
  );
  console.log(
    `全国町字マスター 更新${updated ? "あり" : "なし"}（保存済み ${snapshot.lastModified}、配布元 ${latest}）`,
  );
  if (process.argv.includes("--github-output")) {
    const path = process.env.GITHUB_OUTPUT;
    if (!path) throw new Error("GITHUB_OUTPUT is not set");
    appendFileSync(path, `updated=${updated}\nlatest=${latest}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
