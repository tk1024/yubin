import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: [
    "src/index",
    "src/lite",
    "src/normalize",
    "src/suggest",
    "src/reverse",
  ],
  declaration: true,
  clean: true,
  hooks: {
    "rollup:options"(ctx, options) {
      // 辞書を各形式のJSに埋め込まず、package.jsonのimportsで同じ実体を参照する。
      const dir = join(ctx.options.outDir, "data");
      mkdirSync(dir, { recursive: true });
      options.plugins = [
        {
          name: "shared-dictionaries",
          resolveId(id) {
            const name = id.match(/__generated__\/(\w+)\.cjs$/)?.[1];
            if (!name) return null;
            for (const ext of ["bin", "cjs", "mjs"]) {
              const file = `${name}.${ext}`;
              copyFileSync(
                join(ctx.options.rootDir, "src/__generated__", file),
                join(dir, file),
              );
            }
            return { id: `#dict/${name}`, external: true };
          },
        },
        ...options.plugins,
      ];
    },
  },
  rollup: { emitCJS: true },
});
