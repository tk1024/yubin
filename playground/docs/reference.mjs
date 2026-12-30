import { marked } from "marked";

// 日英で共通の掲載順、関数名、Playgroundの遷移先。
const pages = [
  ["features", "特徴", "Features"],
  ["start", "はじめに", "Quick start"],
  ["sizes", "バンドルサイズ", "Bundle size"],
  ["postal", "郵便番号から住所", "Postal code lookup", "getAddress", "postal"],
  [
    "lite",
    "読み仮名を省いた住所検索",
    "Lightweight lookup",
    "getAddress",
    "lite",
  ],
  ["reverse", "住所から郵便番号", "Reverse lookup", "getPostalCode", "reverse"],
  [
    "resolve",
    "郵便番号の候補と判定理由",
    "Postal code candidates",
    "resolvePostalCode",
    "reverse",
  ],
  ["suggest", "住所サジェスト", "Address suggestions", "suggest", "suggest"],
  [
    "normalize-postal",
    "郵便番号の正規化",
    "Normalize postal codes",
    "normalizePostalCode",
  ],
  [
    "normalize-address",
    "住所の正規化",
    "Normalize addresses",
    "normalizeAddressInput",
  ],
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

// READMEとAPIガイドのうち、目次に直接載らない区切りも両言語で必須。
const markers = new Set([
  ...pages.map(([id]) => id),
  "demo",
  "links",
  "usage",
  "end",
]);

function parseSections(markdown, locale) {
  const sections = new Map();
  let current;
  // コード例の中に書かれたマーカーは区切りとして扱わない。
  for (const token of marked.lexer(markdown)) {
    const marker =
      token.type === "html" &&
      token.raw.trim().match(/^<!-- docs:([\w-]+) -->$/);
    if (!marker) {
      current?.push(token.raw);
      continue;
    }
    const id = marker[1];
    if (!markers.has(id))
      throw new Error(`${locale}: unknown documentation marker: ${id}`);
    if (sections.has(id))
      throw new Error(`${locale}: duplicate documentation marker: ${id}`);
    current = [];
    sections.set(id, current);
  }
  for (const id of markers) {
    if (!sections.has(id))
      throw new Error(`${locale}: missing documentation marker: ${id}`);
  }

  function section(id) {
    const [heading, ...tokens] = sections.get(id);
    if (!/^#{2,3} /.test(heading))
      throw new Error(`${locale}: missing documentation heading: ${id}`);
    const body = tokens.join("").trim();
    if (!body) throw new Error(`${locale}: empty documentation section: ${id}`);
    return { heading, body };
  }

  const usage = section("usage").body.replace(/\n## API\s*$/, "");
  return pages.map(([id, ja, en, name, mode]) => {
    const { heading, body } = section(id);
    const signature = heading.match(/^### (`(\w+)\([^`]+`)/);
    if (signature?.[2] !== name)
      throw new Error(
        `${locale}: unexpected function signature for ${id}: ${heading}`,
      );
    const content = [signature?.[1], body, id === "postal" && usage]
      .filter(Boolean)
      .join("\n\n");
    return { id, title: locale === "en" ? en : ja, name, mode, content };
  });
}

function demoLink({ name, mode }, en) {
  if (!mode) return "";
  let label = en ? "Try in Playground" : "Playgroundで試す";
  if (name === "getPostalCode") {
    label = en
      ? "Try the detailed lookup (resolvePostalCode) in Playground"
      : "Playgroundで詳細版（resolvePostalCode）を試す";
  }
  return `<a class="demo" href="${en ? "../../" : "../"}#${mode}">${label} →</a>`;
}

export function renderReference(markdown, locale) {
  const sections = parseSections(markdown, locale);
  const en = locale === "en";
  let links = "";
  let content = "";
  for (const section of sections) {
    const { id, title, name } = section;
    if (groups[id]) links += `<h3>${groups[id][en ? 1 : 0]}</h3>`;
    const badge = id === "lite" ? " <small>lite</small>" : "";
    const label = name ? `<code>${name}</code>${badge}` : title;
    links += `<a href="#${id}" title="${title}">${label}</a>`;
    content += `<section id="${id}"><h2><a href="#${id}">${title}</a></h2>${marked.parse(section.content)}${demoLink(section, en)}</section>`;
  }
  return `<div class="guide"><aside><details open><summary>${en ? "Contents" : "目次"}</summary>${links}</details></aside><article>${content}</article></div>`;
}
