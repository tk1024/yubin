import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { renderReference } from "./docs/reference.mjs";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const sources = ["", ".en"].map((suffix) => [
  file(`../README${suffix}.md`),
  file(`../docs/api${suffix}.md`),
]);
const watchedFiles = sources.flat();

export default defineConfig({
  build: {
    rolldownOptions: {
      input: ["index.html", "docs/index.html", "docs/en/index.html"].map(file),
    },
  },
  plugins: [
    {
      name: "readme-docs",
      configureServer(server) {
        server.watcher.add(watchedFiles);
        server.watcher.on("change", (path) => {
          if (watchedFiles.includes(path))
            server.ws.send({ type: "full-reload" });
        });
      },
      transformIndexHtml(html, { filename }) {
        if (!html.includes("<!-- reference -->")) return;
        const en = filename === file("docs/en/index.html");
        const markdown = sources[Number(en)]
          .map((path) => readFileSync(path, "utf8"))
          .join("\n");
        return html.replace("<!-- reference -->", () =>
          renderReference(markdown, en ? "en" : "ja"),
        );
      },
    },
  ],
});
