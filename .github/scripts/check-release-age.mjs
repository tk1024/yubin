import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const cooldown = 72 * 60 * 60 * 1000;
const concurrency = 4;

// pnpm の packages キーだけを受け取り、URL やローカル参照は許可しない。
const packageKey =
  /^((?:@[\w-][\w.-]*\/)?[\w-][\w.-]*)@(\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)$/;

async function readMetadata(name, request) {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await request(url, {
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`${name}: npm HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      // 接続の中断とタイムアウトだけを再試行し、検証できなければ停止する。
      if (!(error instanceof TypeError || error.name === "TimeoutError"))
        throw error;
      if (attempt === 2)
        throw new Error(`${name}: npm request failed`, { cause: error });
      await delay(500 * 2 ** attempt);
    }
  }
}

async function checkPackage(name, versions, now, request) {
  const metadata = await readMetadata(name, request);
  if (metadata?.name !== name)
    throw new Error(`${name}: unexpected npm package`);

  for (const version of versions) {
    const key = `${name}@${version}`;
    const value = metadata.time?.[version];
    const published = Date.parse(value);
    // Date.parse は日付の一部が欠けていても補完するので、npm の UTC 表記に戻して照合する。
    if (
      !Number.isFinite(published) ||
      new Date(published).toISOString() !== value
    ) {
      throw new Error(`${key}: missing or invalid npm publication time`);
    }
    const eligible = published + cooldown;
    if (eligible > now) {
      throw new Error(
        `${key}: 72h cooldown ends at ${new Date(eligible).toISOString()}`,
      );
    }
  }
}

export async function checkReleaseAge(keys, now = Date.now(), request = fetch) {
  if (!Array.isArray(keys)) throw new Error("Expected a list of npm packages");
  const packages = new Map();
  for (const key of keys) {
    const match = typeof key === "string" && packageKey.exec(key);
    if (!match)
      throw new Error("Expected an npm package name and exact version");
    const [, name, version] = match;
    if (!packages.has(name)) packages.set(name, new Set());
    packages.get(name).add(version);
  }
  const entries = [...packages];
  for (let i = 0; i < entries.length; i += concurrency) {
    await Promise.all(
      entries
        .slice(i, i + concurrency)
        .map(([name, versions]) => checkPackage(name, versions, now, request)),
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const keys = JSON.parse(readFileSync(process.argv[2], "utf8"));
  await checkReleaseAge(keys);
  console.log(`Verified 72h cooldown for ${keys.length} npm package versions.`);
}
