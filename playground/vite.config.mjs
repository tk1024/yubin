import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { resolvePostalCode } from "yubin/reverse";
import { renderHowItWorks, renderReference } from "./docs/reference.mjs";
import { renderHeader } from "./header.mjs";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const inputs = new Map([[file("index.html"), { page: "playground" }]]);
for (const en of [false, true]) {
  const dir = en ? "en/" : "";
  const suffix = en ? ".en.md" : ".md";
  inputs.set(file(`docs/${dir}index.html`), {
    page: "docs",
    en,
    sources: [file(`../README${suffix}`), file(`../docs/api${suffix}`)],
  });
  inputs.set(file(`how-it-works/${dir}index.html`), {
    page: "how",
    en,
    sources: [file(`../docs/how-it-works${suffix}`)],
  });
}
const watchedFiles = [...inputs.values()].flatMap(
  ({ sources }) => sources ?? [],
);

export default defineConfig({
  build: {
    rolldownOptions: { input: [...inputs.keys()] },
  },
  plugins: [
    {
      name: "yubin-docs",
      configureServer(server) {
        server.watcher.add(watchedFiles);
        server.watcher.on("change", (path) => {
          if (watchedFiles.includes(path))
            server.ws.send({ type: "full-reload" });
        });
      },
      transformIndexHtml: {
        order: "pre",
        handler(html, { filename }) {
          const input = inputs.get(filename);
          if (!input) return html;
          const { page, en, sources } = input;
          const shell = html.replace("<!-- header -->", () =>
            renderHeader(page, en),
          );
          if (!sources) return shell;
          const locale = en ? "en" : "ja";
          const markdown = sources
            .map((path) => readFileSync(path, "utf8"))
            .join("\n");
          return page === "docs"
            ? shell.replace("<!-- reference -->", () =>
                renderReference(markdown, locale),
              )
            : shell.replace("<!-- how-it-works -->", () =>
                renderHowItWorks(markdown, locale, resolvePostalCode),
              );
        },
      },
    },
  ],
});
