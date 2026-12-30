import { type Address, normalizePostalCode } from "yubin";
import type { LiteAddress } from "yubin/lite";
import type { PostalCodeResult } from "yubin/reverse";
import type { SuggestResult } from "yubin/suggest";
import { highlightCode } from "./highlight";
import type { Mode, SearchResult } from "./search";

type Select = (mode: Mode, input: string) => void;
type GoToPage = (offset: number) => void;
export const byId = (id: string) => document.getElementById(id)!;
const output = byId("output");
let hideNotice: number;

export function element(tag: string, text = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
export function button(text: string, action: () => void, className = "") {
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
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    byId("notice").textContent = "コピーしました";
  } catch {
    byId("notice").textContent = "コピーできませんでした";
  }
  clearTimeout(hideNotice);
  hideNotice = window.setTimeout(() => (byId("notice").textContent = ""), 1800);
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
function addressSummary(
  symbol: string,
  title: string,
  reading: string,
  copyText = title,
) {
  const summary = element("div", "", "summary");
  const marker = element("span", "", "marker");
  marker.append(icon(symbol));
  const content = element("div");
  content.append(element("strong", title));
  if (reading) content.append(element("p", reading));
  const save = button("", () => copy(copyText));
  save.setAttribute("aria-label", "検索結果をコピー");
  save.append(icon("copy"));
  summary.append(marker, content, save);
  output.append(summary);
}
export function hint(text: string) {
  output.append(element("p", text, "hint"));
}
const postal = (s: string) => s.slice(0, 3) + "-" + s.slice(3);
function forward(value: Address | LiteAddress | null, input: string) {
  if (!value) {
    hint(
      normalizePostalCode(input)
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
  addressSummary("pin", address, reading);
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
function reverse(result: PostalCodeResult, select: Select) {
  if (result.status === "notFound")
    return hint("町域まで入力するか、住所サジェストで候補を探してください。");
  if (result.status === "unique") {
    const first = result.candidates[0];
    const number = postal(result.postalCode);
    addressSummary("mail", "〒" + number, first.address, number);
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
function suggestions(
  result: SuggestResult,
  { offset, limit }: { offset: number; limit: number },
  select: Select,
  goToPage: GoToPage,
) {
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
    const prev = button("前へ", () => goToPage(offset - limit));
    const next = button("次へ", () => goToPage(offset + limit));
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

export function disableResultActions() {
  // 再検索を待つ間やIME変換中は、前の結果を表示したままボタン操作だけを止める。
  for (const button of output.querySelectorAll("button"))
    button.disabled = true;
}

export function beginSearch(code: string) {
  output.replaceChildren();
  highlight("snippet", code);
  byId("elapsed").textContent = "—";
  highlight("json", "");
}

export function showLoadError() {
  output.replaceChildren();
  hint("辞書を読み込めませんでした。ページを再読み込みしてください。");
}

export function showResult(
  result: SearchResult,
  select: Select,
  goToPage: GoToPage,
) {
  output.replaceChildren();
  byId("elapsed").textContent =
    result.ms < 0.01 ? "< 0.01 ms" : result.ms.toFixed(2) + " ms";
  switch (result.mode) {
    case "postal":
      forward(result.value, result.input);
      break;
    case "reverse":
      reverse(result.value, select);
      break;
    case "suggest":
      suggestions(result.value, result.page, select, goToPage);
      break;
  }
  highlight("json", JSON.stringify(result.value, null, 2));
}
