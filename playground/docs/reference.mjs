import { marked } from "marked";

// 日英で共通の掲載順、関数名、Playgroundの遷移先。
const reverseDemo = { hash: "reverse", name: "resolvePostalCode" };
const pages = [
  ["features", "特徴", "Features"],
  ["start", "はじめに", "Quick start"],
  ["sizes", "バンドルサイズ", "Bundle size"],
  [
    "postal",
    "郵便番号から住所",
    "Postal code lookup",
    "getAddress",
    { hash: "postal" },
  ],
  [
    "lite",
    "読み仮名を省いた住所検索",
    "Lightweight lookup",
    "getAddress",
    { hash: "lite" },
  ],
  [
    "reverse",
    "住所から郵便番号",
    "Reverse lookup",
    "getPostalCode",
    reverseDemo,
  ],
  [
    "resolve",
    "郵便番号の候補と判定理由",
    "Postal code candidates",
    reverseDemo.name,
    reverseDemo,
  ],
  [
    "suggest",
    "住所サジェスト",
    "Address suggestions",
    "suggest",
    { hash: "suggest" },
  ],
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

function parseSections(markdown, locale, markers) {
  const sections = new Map();
  let current;
  // コード例の中に書かれたマーカーは区切りとして扱わない。
  for (const token of marked.lexer(markdown)) {
    const marker =
      token.type === "html" &&
      token.raw.trim().match(/^<!-- docs:([\w-]+) -->$/);
    if (!marker) {
      marked.walkTokens([token], (part) => {
        if (part.type === "html" && part.raw.includes("<!-- docs:"))
          throw new Error(
            `${locale}: misplaced documentation marker: ${part.raw.trim()}`,
          );
      });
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

  return function section(id) {
    const [heading, ...tokens] = sections.get(id);
    if (!/^#{2,3} /.test(heading))
      throw new Error(`${locale}: missing documentation heading: ${id}`);
    const body = tokens.join("").trim();
    if (!body) throw new Error(`${locale}: empty documentation section: ${id}`);
    return { heading, body };
  };
}

export function renderReference(markdown, locale) {
  const section = parseSections(markdown, locale, markers);
  const usage = section("usage").body.replace(/\n## API\s*$/, "");
  const sections = pages.map(([id, ja, en, name, demo]) => {
    const { heading, body } = section(id);
    const signature = heading.match(/^### (`(\w+)\([^`]+`)/);
    if (signature?.[2] !== name)
      throw new Error(
        `${locale}: unexpected function signature for ${id}: ${heading}`,
      );
    const content = [signature?.[1], body, id === "postal" && usage]
      .filter(Boolean)
      .join("\n\n");
    return {
      id,
      title: locale === "en" ? en : ja,
      name,
      demo,
      content: marked.parse(content),
    };
  });
  return renderGuide(sections, locale, groups);
}

function demoLink({ id, name, demo }, en) {
  if (id === "features") {
    const root = en ? "../../" : "../";
    return `<div class="guide-links">
      <a class="demo" href="${root}">${en ? "Try in Playground" : "Playground で試す"} →</a>
      <a class="demo" href="${root}how-it-works/${en ? "en/" : ""}">${en ? "How it works" : "検索の仕組みを読む"} →</a>
    </div>`;
  }
  if (!demo) return "";
  let label = en ? "Try in Playground" : "Playgroundで試す";
  if (demo.name && demo.name !== name) {
    label = en
      ? `Try the detailed lookup (${demo.name}) in Playground`
      : `Playgroundで詳細版（${demo.name}）を試す`;
  }
  return `<a class="demo" href="${en ? "../../" : "../"}#${demo.hash}">${label} →</a>`;
}

function renderGuide(sections, locale, groups) {
  const en = locale === "en";
  let links = "";
  let content = "";
  for (const section of sections) {
    const { id, title, name } = section;
    if (groups[id]) links += `<h3>${groups[id][en ? 1 : 0]}</h3>`;
    const badge = id === "lite" ? " <small>lite</small>" : "";
    const label = name ? `<code>${name}</code>${badge}` : title;
    links += `<a href="#${id}" title="${title}">${label}</a>`;
    content += `<section id="${id}"><h2><a href="#${id}">${title}</a></h2>${section.content}${demoLink(section, en)}</section>`;
  }
  return `<div class="guide"><aside aria-label="${en ? "Contents" : "目次"}"><details open><summary>${en ? "Contents" : "目次"}</summary>${links}</details></aside><article>${content}</article></div>`;
}

const steps = new Set([
  "narrow",
  "conditions",
  "postal",
  "suggest",
  "dictionary",
]);

export function renderHowItWorks(markdown, locale, resolvePostalCode) {
  const en = locale === "en";
  const section = parseSections(markdown, locale, steps);
  const sections = [...steps].map((id) => {
    const { heading, body } = section(id);
    const title = heading.replace(/^## /, "").trim();
    const root = en ? "../../" : "../";
    const html = marked
      .parse(body)
      .replaceAll('href="https://tk1024.github.io/yubin/', `href="${root}`);
    const content = html.replace("<!-- comparison -->", () =>
      lookupExample(en, resolvePostalCode),
    );
    return { id, title, content };
  });
  return renderGuide(sections, locale, {
    narrow: ["住所から郵便番号", "Reverse lookup"],
    postal: ["住所の検索", "Address lookup"],
    dictionary: ["データ", "Data"],
  });
}

// 検索結果だけを静的 HTML に含める。説明を読むために辞書をダウンロードする必要はない。
function lookupExample(en, resolvePostalCode) {
  const escapeHtml = (value) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  const inputs = ["日本橋", "中央区日本橋", "東京都中央区日本橋"];
  const examples = inputs.map((input, i) => {
    const { candidates, status } = resolvePostalCode(input);
    const rows = candidates
      .map(
        ({ address, postalCode }) =>
          `<li><span>${escapeHtml(address)}</span><code>${escapeHtml(postalCode)}</code></li>`,
      )
      .join("");
    const n = candidates.length;
    const count = en ? (n === 1 ? "1 match" : `${n} matches`) : `候補 ${n} 件`;
    return `<label><input type="radio" name="address" ${i === 0 ? "checked" : ""}>${input}</label>
      <div class="matches">
        <div class="row"><strong>${count}</strong><code>${status}</code></div>
        <ul>${rows}</ul>
      </div>`;
  });
  return `<fieldset class="lookup-example"><legend>${en ? "Select an address to compare matches" : "入力を切り替えて候補を比較"}</legend>
    <div class="address-options">${examples.join("")}</div></fieldset>`;
}
