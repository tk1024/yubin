import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type Manifest, parseManifest } from "./release-plan";

const dictionaries = ["chunks", "kana", "offices", "address", "reverse"];

// 反映中は辞書をいったん退避し、取得記録が揃ってから新しい辞書を公開する。
export async function stageDictionaries(
  root: string,
  generate: (dir: string) => Promise<Manifest>,
) {
  const output = join(root, "src", "__generated__");
  const manifest = join(root, "postal-data.json");
  const stage = join(root, "raw", ".dictionary-build");
  const next = join(stage, "next");
  const metadata = join(stage, "postal-data.json");

  // 同時実行や強制終了後に、別の生成物や復旧用の退避先を上書きしない。
  const recovery = `Check for another build before touching ${stage}. See docs/development.en.md or docs/development.md for recovery steps.`;
  try {
    mkdirSync(stage);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`Dictionary staging directory already exists. ${recovery}`);
  }
  let keepBackup = false;
  try {
    mkdirSync(next);
    const data = parseManifest(await generate(next));
    for (const name of dictionaries) {
      for (const ext of ["bin", "cjs", "mjs", "d.cts"]) {
        const file = join(next, `${name}.${ext}`);
        const stat = statSync(file);
        if (!stat.isFile() || !stat.size)
          throw new Error(`Invalid file: ${file}`);
      }
    }
    writeFileSync(metadata, `${JSON.stringify(data, null, 2)}\n`);
    if (existsSync(manifest) && !statSync(manifest).isFile())
      throw new Error(`Invalid file: ${manifest}`);
    // このビルドで管理しないファイルは維持する。
    if (existsSync(output)) {
      for (const file of readdirSync(output)) {
        const dest = join(next, file);
        if (!existsSync(dest))
          cpSync(join(output, file), dest, { recursive: true });
      }
    }

    const undo: [string, string][] = [];
    function move(from: string, to: string) {
      renameSync(from, to);
      undo.push([to, from]);
    }
    try {
      if (existsSync(output)) move(output, join(stage, "previous"));
      if (existsSync(manifest)) move(manifest, join(stage, "previous.json"));
      move(metadata, manifest);
      move(next, output);
    } catch (error) {
      try {
        for (const [from, to] of undo.reverse()) renameSync(from, to);
      } catch (rollbackError) {
        keepBackup = true;
        throw Object.assign(
          new Error(`Dictionary update and rollback failed. ${recovery}`),
          { errors: [error, rollbackError] },
        );
      }
      throw error;
    }
  } finally {
    if (!keepBackup) rmSync(stage, { recursive: true, force: true });
  }
}
