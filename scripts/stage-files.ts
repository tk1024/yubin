import { lstatSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

// 退避と反映の両方を記録して、途中で失敗したら同じ手順を逆順でたどる。
export async function withStaging<T>(
  stage: string,
  recovery: string,
  update: (move: (from: string, to: string) => void) => Promise<T>,
) {
  try {
    mkdirSync(stage);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`Staging directory already exists. ${recovery}`);
  }

  const undo: [string, string][] = [];
  function move(from: string, to: string) {
    renameSync(from, to);
    undo.push([to, from]);
  }
  let keepBackup = false;
  try {
    return await update(move);
  } catch (error) {
    try {
      for (const [from, to] of undo.reverse()) renameSync(from, to);
    } catch (rollbackError) {
      keepBackup = true;
      throw Object.assign(
        new Error(`Update and rollback failed. ${recovery}`),
        {
          errors: [error, rollbackError],
        },
      );
    }
    throw error;
  } finally {
    if (!keepBackup) rmSync(stage, { recursive: true, force: true });
  }
}

export function stageFiles<T>(
  dir: string,
  group: string,
  files: string[],
  prepare: (stage: string) => Promise<T>,
) {
  mkdirSync(dir, { recursive: true });
  const stage = join(dir, `.${group}-update`);
  const recovery = `Check for another update before touching ${stage}. Preserve the staging directory and inspect any .previous backups before retrying. See docs/development.md or docs/development.en.md.`;
  return withStaging(stage, recovery, async (move) => {
    const result = await prepare(stage);
    for (const file of files) {
      const target = join(dir, file);
      const current = lstatSync(target, { throwIfNoEntry: false });
      if (!current) continue;
      if (!current.isFile()) throw new Error(`Invalid file: ${target}`);
      move(target, join(stage, `${file}.previous`));
    }
    for (const file of files) move(join(stage, file), join(dir, file));
    return result;
  });
}
