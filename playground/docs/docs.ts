import { highlightCode } from "../highlight";

const en = document.documentElement.lang === "en";
const toc = document.querySelector("details");
const language = document.querySelector<HTMLAnchorElement>("#language");
if (!toc || !language) throw new Error("Missing documentation navigation");
const mobile = matchMedia("(max-width: 800px)");
const layout = () => {
  toc.open = !mobile.matches;
};
layout();
mobile.addEventListener("change", layout);
const links = [...toc.querySelectorAll("a")];
const sections = [...document.querySelectorAll("article section")];
const update = () => {
  let current = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top <= 110) current = i;
  });
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2)
    current = sections.length - 1;
  links.forEach((link, i) => {
    if (current === i) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
  language.hash = links[current].hash;
};
toc.addEventListener("click", (event) => {
  if (
    mobile.matches &&
    event.target instanceof Element &&
    event.target.closest("a")
  )
    toc.open = false;
});
window.addEventListener("scroll", update, { passive: true });
window.addEventListener("pageshow", update);
update();

for (const code of document.querySelectorAll<HTMLElement>("article p > code")) {
  if (/^\w+\(\w+\??:/.test(code.textContent)) {
    code.classList.add("signature");
    highlightCode(code, code.textContent);
  }
}

for (const pre of document.querySelectorAll("pre")) {
  const code = pre.querySelector("code");
  if (code) highlightCode(code, code.textContent);
  const block = document.createElement("div");
  block.className = "example";
  const bar = document.createElement("div");
  bar.className = "row";
  bar.textContent = pre.querySelector("code")?.classList.contains("language-ts")
    ? "TypeScript"
    : "Terminal";
  const copy = document.createElement("button");
  const label = en ? "Copy" : "コピー";
  copy.textContent = label;
  copy.setAttribute("aria-live", "polite");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent.trimEnd());
      copy.textContent = en ? "Copied" : "コピーしました";
    } catch {
      window.getSelection()?.selectAllChildren(pre);
      copy.textContent = en ? "Text selected" : "選択しました";
    }
    setTimeout(() => {
      copy.textContent = label;
    }, 1600);
  };
  bar.append(copy);
  pre.replaceWith(block);
  block.append(bar, pre);
}

// 型名の最初の出現箇所が定義。型のコードはコピー時にもそのまま残す。
const definitions = new Map<string, HTMLElement>();
for (const token of document.querySelectorAll<HTMLElement>("#types .ts-type")) {
  const name = token.textContent;
  if (!name.endsWith("Address") || definitions.has(name)) continue;
  token.id = name;
  token.tabIndex = -1;
  definitions.set(name, token);
}
for (const code of document.querySelectorAll("#postal :is(p, li) > code")) {
  for (const node of Array.from(code.childNodes)) {
    const parts = node.textContent?.split(/(\b\w*Address\b)/);
    if (!parts?.some((name) => definitions.has(name))) continue;
    node.replaceWith(
      ...parts.map((name) => {
        if (!definitions.has(name)) return name;
        const link = document.createElement("a");
        link.href = `#${name}`;
        link.textContent = name;
        return link;
      }),
    );
  }
}
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) {
    requestAnimationFrame(() =>
      definitions.get(location.hash.slice(1))?.scrollIntoView(),
    );
  }
});
