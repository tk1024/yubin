import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: ["src/index", "src/normalize"],
  declaration: true,
  clean: true,
  rollup: {
    emitCJS: true,
  },
});
