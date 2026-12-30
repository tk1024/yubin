import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { defineConfig } from "vite";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const pages = [
  ["features", "特徴", "Features"],
  ["start", "はじめに", "Quick start"],
  ["sizes", "バンドルサイズ", "Bundle size"],
  ["postal", "郵便番号から住所", "Postal code lookup"],
  ["lite", "読み仮名を省いた住所検索", "Lightweight lookup"],
  ["reverse", "住所から郵便番号", "Reverse lookup"],
  ["resolve", "郵便番号の候補と判定理由", "Postal code candidates"],
  ["suggest", "住所サジェスト", "Address suggestions"],
  ["normalize-postal", "郵便番号の正規化", "Normalize postal codes"],
  ["normalize-address", "住所の正規化", "Normalize addresses"],
  ["offices", "ビルと事業所", "Buildings and offices"],
  ["regions", "地域別の表記", "Regional formats"],
  ["types", "住所の型", "Address types"],
  ["data", "データの出典", "Data sources"],
];
const groups = {
  features: ["ガイド", "Guide"],
  postal: ["関数", "Functions"],
  offices: ["リファレンス", "Reference"],
};
const sources = ["", ".en"].map((suffix) => [
  file(`../README${suffix}.md`),
  file(`../docs/api${suffix}.md`),
]);
const watchedFiles = sources.flat();

function reference(en) {
  const md = sources[Number(en)]
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  const [, ...parts] = md.split(/<!-- docs:([\w-]+) -->\s*/);
  const text = new Map();
  const functions = new Map();
  for (let i = 0; i < parts.length; i += 2) {
    const [heading, ...lines] = parts[i + 1].trim().split("\n");
    const signature = heading.match(/^### (`(\w+)\([^`]+`)/);
    if (signature) functions.set(parts[i], signature[2]);
    text.set(parts[i], [signature?.[1], ...lines].join("\n").trim());
  }
  for (const id of ["demo", "links", "postal", "usage", "end"]) {
    if (!text.has(id)) throw new Error("Missing documentation marker: " + id);
  }
  text.set(
    "postal",
    text.get("postal") + "\n\n" + text.get("usage").replace(/\n## API\s*$/, ""),
  );
  let links = "",
    content = "";
  for (const [id, ja, english] of pages) {
    const title = en ? english : ja;
    const body = text.get(id);
    if (!body) throw new Error("Missing documentation section: " + id);
    if (groups[id]) {
      links += `<h3>${groups[id][en ? 1 : 0]}</h3>`;
    }
    const name = functions.get(id);
    const badge = id === "lite" ? " <small>lite</small>" : "";
    const label = name ? `<code>${name}</code>${badge}` : title;
    links += `<a href="#${id}" title="${title}">${label}</a>`;
    const mode = id === "resolve" ? "reverse" : id;
    const demo = ["postal", "lite", "reverse", "suggest"].includes(mode)
      ? `<a class="demo" href="${en ? "../../" : "../"}#${mode}">${en ? "Try in Playground" : "Playgroundで試す"} →</a>`
      : "";
    content += `<section id="${id}"><h2><a href="#${id}">${title}</a></h2>${marked.parse(body)}${demo}</section>`;
  }
  return `<div class="guide"><aside><details open><summary>${en ? "Contents" : "目次"}</summary>${links}</details></aside><article>${content}</article></div>`;
}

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
          if (watchedFiles.includes(path)) server.ws.send({ type: "full-reload" });
        });
      },
      transformIndexHtml(html, { filename }) {
        if (html.includes("<!-- reference -->"))
          return html.replace("<!-- reference -->", () =>
            reference(filename === file("docs/en/index.html")),
          );
      },
    },
  ],
});
