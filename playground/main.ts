import {
  beginSearch,
  button,
  byId,
  copy,
  disableResultActions,
  element,
  hint,
  showLoadError,
  showResult,
} from "./render";
import { type Mode, loadLookup, planSearch, snippet } from "./search";

const query = byId("query") as HTMLInputElement;
const lite = byId("lite") as HTMLInputElement;
const form = query.form!;
const modes = {
  postal: { label: "郵便番号", examples: ["150-0001", "100-0001", "060-8611"] },
  reverse: {
    label: "住所",
    examples: ["大阪市北区梅田", "日本橋", "仙台市青葉区中央アエル2F"],
  },
  suggest: { label: "住所の一部", examples: ["中央区", "博多", "東"] },
};
const inputs = {
  postal: modes.postal.examples[0],
  reverse: modes.reverse.examples[0],
  suggest: modes.suggest.examples[0],
};
let mode: Mode = "postal";
let offset = 0;
let timer: number;
let revision = 0;

function goToPage(next: number) {
  offset = next;
  run();
}

async function run() {
  const current = ++revision;
  clearTimeout(timer);
  const search = planSearch(mode, query.value, lite.checked, offset);
  inputs[mode] = search.input;
  byId("erase").hidden = !search.input;
  beginSearch(snippet(search));
  if (!search.input.trim())
    return hint(modes[mode].label + "を入力してください。");
  if (search.mode !== "postal") hint("辞書を読み込んでいます…");

  let result;
  try {
    const lookup = await loadLookup(search);
    if (current !== revision) return;
    result = lookup();
  } catch {
    if (current === revision) showLoadError();
    return;
  }
  showResult(result, select, goToPage);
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
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  b.onclick = () => copy(byId(b.dataset.copy!).textContent ?? "");
}

query.oninput = (event) => {
  revision++;
  disableResultActions();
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
