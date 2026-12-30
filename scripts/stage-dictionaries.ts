import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type Manifest, parseManifest } from "./release-plan";
import { withStaging } from "./stage-files";
import { dictionaries } from "./write-dictionary";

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
  return withStaging(stage, recovery, async (move) => {
    mkdirSync(next);
    const data = parseManifest(await generate(next));
    const files = dictionaries.flatMap((name) =>
      ["bin", "cjs", "mjs", "d.cts"].map((ext) => `${name}.${ext}`),
    );
    for (const file of [...files, "kotopack.cjs", "kotopack.mjs"]) {
      const path = join(next, file);
      const stat = statSync(path);
      if (!stat.isFile() || !stat.size)
        throw new Error(`Invalid file: ${path}`);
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

    if (existsSync(output)) move(output, join(stage, "previous"));
    if (existsSync(manifest)) move(manifest, join(stage, "previous.json"));
    move(metadata, manifest);
    move(next, output);
  });
}
