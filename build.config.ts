import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: ["src/index", "src/normalize", "src/suggest"],
  declaration: true,
  clean: true,
  rollup: {
    emitCJS: true,
  },
});
