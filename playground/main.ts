import { highlightCode } from "./highlight";
import { type Address, getAddress, normalizePostalCode } from "yubin";
import { getAddress as getLiteAddress, type LiteAddress } from "yubin/lite";
import type { PostalCodeResult } from "yubin/reverse";
import type { SuggestResult } from "yubin/suggest";

const byId = (id: string) => document.getElementById(id)!;
const query = byId("query") as HTMLInputElement;
const lite = byId("lite") as HTMLInputElement;
const output = byId("output");
const form = query.form!;
const modes = {
  postal: { label: "郵便番号", examples: ["150-0001", "100-0001", "060-8611"] },
  reverse: {
    label: "住所",
    examples: ["大阪市北区梅田", "日本橋", "仙台市青葉区中央アエル2F"],
  },
  suggest: { label: "住所の一部", examples: ["中央区", "博多", "東"] },
};
type Mode = keyof typeof modes;
const inputs = {
  postal: modes.postal.examples[0],
  reverse: modes.reverse.examples[0],
  suggest: modes.suggest.examples[0],
};
let mode: Mode = "postal";
let offset = 0;
const limit = 10;
let timer: number;
let hideNotice: number;

function element(tag: string, text = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function button(text: string, action: () => void, className = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.textContent = text;
  b.addEventListener("click", action);
  return b;
}
function icon(name: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    byId("notice").textContent = "コピーしました";
  } catch {
    byId("notice").textContent = "コピーできませんでした";
  }
  clearTimeout(hideNotice);
  hideNotice = window.setTimeout(() => (byId("notice").textContent = ""), 1800);
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  b.onclick = () => copy(byId(b.dataset.copy!).textContent ?? "");
}

// コードとJSONは表示専用。入力値をHTMLやJavaScriptとして実行しない。
function highlight(id: string, text: string) {
  const node = byId(id);
  highlightCode(node, text);
  node.parentElement!.scrollTo(0, 0);
  document.querySelector<HTMLButtonElement>(
    '[data-copy="' + id + '"]',
  )!.disabled = !text;
}
function addressSummary(title: string, reading: string, copyText = title) {
  const summary = element("div", "", "summary");
  const marker = element("span", "", "marker");
  marker.append(icon(mode === "postal" ? "pin" : "mail"));
  const content = element("div");
  content.append(element("strong", title));
  if (reading) content.append(element("p", reading));
  const save = button("", () => copy(copyText));
  save.setAttribute("aria-label", "検索結果をコピー");
  save.append(icon("copy"));
  summary.append(marker, content, save);
  output.append(summary);
}
function hint(text: string) {
  output.append(element("p", text, "hint"));
}
const postal = (s: string) => s.slice(0, 3) + "-" + s.slice(3);
function forward(value: Address | LiteAddress | null) {
  if (!value) {
    hint(
      normalizePostalCode(query.value)
        ? "該当する住所が見つかりません。"
        : "郵便番号は7桁の数字で入力してください。",
    );
    return;
  }
  const office = value.source === "jigyosyo";
  const address =
    value.prefecture +
    value.city +
    value.town +
    (office ? value.streetAddress : "");
  const reading =
    "prefectureKana" in value
      ? [value.prefectureKana, value.cityKana, value.townKana].join(" ")
      : "";
  addressSummary(address, reading);
  const rows = [
    ["都道府県", value.prefecture],
    ["市区町村", value.city],
    ["町域", value.town],
    ...(office
      ? [
          ["番地など", value.streetAddress],
          ["事業所名", value.companyName],
          ["取扱郵便局", value.postOffice],
        ]
      : []),
    ["市区町村コード", value.jisCode],
    ["データ種別", office ? "事業所個別郵便番号" : "一般郵便番号"],
  ];
  const list = element("dl");
  for (const [key, val] of rows) {
    const row = element("div");
    row.append(element("dt", key), element("dd", val || "—"));
    list.append(row);
  }
  output.append(list);
}
function reverse(result: PostalCodeResult) {
  if (result.status === "notFound")
    return hint("町域まで入力するか、住所サジェストで候補を探してください。");
  if (result.status === "unique") {
    const first = result.candidates[0];
    const number = postal(result.postalCode);
    addressSummary("〒" + number, first.address, number);
    if (first.source === "jigyosyo") hint(first.companyName);
    if (first.condition) hint("適用条件　" + first.condition);
    return;
  }
  hint(
    result.status === "unresolved"
      ? "郵便番号を確定できません。住所や番地、建物名をご確認ください。"
      : "複数の郵便番号が該当します。候補を選ぶと住所を確認できます。",
  );
  const list = element("div", "", "choices");
  for (const c of result.candidates) {
    const choice = button(
      "",
      () => select("postal", postal(c.postalCode)),
      "choice",
    );
    const label = element("span", c.address);
    if (c.condition || c.source === "jigyosyo")
      label.append(
        element("small", c.source === "jigyosyo" ? c.companyName : c.condition),
      );
    choice.append(label, element("span", "〒" + postal(c.postalCode)));
    list.append(choice);
  }
  output.append(list);
}
function suggestions(result: SuggestResult) {
  if (!result.items.length)
    return hint(
      "候補が見つかりません。市区町村名や町域名の先頭から入力してください。",
    );
  hint("候補を選ぶと郵便番号を検索できます。");
  const list = element("div", "", "choices");
  for (const item of result.items) {
    const choice = button("", () => select("reverse", item.address), "choice");
    choice.append(
      element("span", item.address),
      element("span", item.match === "exact" ? "完全一致" : "前方一致"),
    );
    list.append(choice);
  }
  output.append(list);
  if (offset || result.hasMore) {
    const page = element("div", "", "page");
    const prev = button("前へ", () => {
      offset -= limit;
      run();
    });
    const next = button("次へ", () => {
      offset += limit;
      run();
    });
    prev.disabled = !offset;
    next.disabled = !result.hasMore;
    page.append(
      prev,
      element(
        "span",
        offset + 1 + "〜" + (offset + result.items.length) + "件目",
      ),
      next,
    );
    output.append(page);
  }
}

let revision = 0;
async function run() {
  const current = ++revision;
  clearTimeout(timer);
  const input = query.value;
  inputs[mode] = input;
  byId("erase").hidden = !input;
  output.replaceChildren();
  const name = {
    postal: "getAddress",
    reverse: "resolvePostalCode",
    suggest: "suggest",
  }[mode];
  const path = mode === "postal" ? (lite.checked ? "/lite" : "") : "/" + mode;
  const args =
    JSON.stringify(input) +
    (mode === "suggest"
      ? `, {\n  limit: ${limit},\n  offset: ${offset},\n}`
      : "");
  highlight(
    "snippet",
    `import { ${name} } from "yubin${path}";\n\nconst result = ${name}(${args});`,
  );
  byId("elapsed").textContent = "—";
  if (!input.trim()) {
    hint(modes[mode].label + "を入力してください。");
    highlight("json", "");
    return;
  }
  const display = <T>(lookup: () => T, show: (result: T) => void) => {
    const start = performance.now();
    const result = lookup();
    const ms = performance.now() - start;
    byId("elapsed").textContent =
      ms < 0.01 ? "< 0.01 ms" : ms.toFixed(2) + " ms";
    show(result);
    highlight("json", JSON.stringify(result, null, 2));
  };
  if (mode === "postal")
    display(
      () => (lite.checked ? getLiteAddress(input) : getAddress(input)),
      forward,
    );
  else {
    hint("辞書を読み込んでいます…");
    highlight("json", "");
    try {
      if (mode === "reverse") {
        const { resolvePostalCode } = await import("yubin/reverse");
        if (current !== revision) return;
        output.replaceChildren();
        display(() => resolvePostalCode(input), reverse);
      } else {
        const { suggest } = await import("yubin/suggest");
        if (current !== revision) return;
        output.replaceChildren();
        display(() => suggest(input, { limit, offset }), suggestions);
      }
    } catch {
      if (current !== revision) return;
      output.replaceChildren();
      hint("辞書を読み込めませんでした。ページを再読み込みしてください。");
    }
  }
}
function select(next: Mode, value = inputs[next]) {
  mode = next;
  offset = 0;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
    b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  }
  const { label, examples } = modes[mode];
  byId("label").textContent = label;
  lite.parentElement!.hidden = byId("prefix").hidden = mode !== "postal";
  query.inputMode = mode === "postal" ? "numeric" : "text";
  query.placeholder = examples[0];
  query.value = value;
  byId("samples").replaceChildren(
    element("span", "入力例"),
    ...examples.map((text) => button(text, () => select(mode, text))),
  );
  run();
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
  b.onclick = () => select(b.dataset.mode as Mode);
}
query.oninput = (event) => {
  revision++;
  // 再検索を待つ間やIME変換中に、前の候補やページ送りで入力を上書きしない。
  for (const button of output.querySelectorAll("button")) button.disabled = true;
  inputs[mode] = query.value;
  clearTimeout(timer);
  offset = 0;
  byId("erase").hidden = !query.value;
  if (!(event as InputEvent).isComposing) timer = window.setTimeout(run, 140);
};
query.addEventListener("compositionend", () => {
  clearTimeout(timer);
  timer = window.setTimeout(run, 140);
});
form.onsubmit = (event) => {
  event.preventDefault();
  run();
};
lite.onchange = run;
byId("erase").onclick = () => {
  query.value = "";
  offset = 0;
  run();
  query.focus();
};
byId("credits").onclick = () => document.querySelector("dialog")!.showModal();
function openExample() {
  const example = location.hash.slice(1);
  lite.checked = example === "lite";
  select(example === "reverse" || example === "suggest" ? example : "postal");
}
window.addEventListener("hashchange", openExample);
openExample();
