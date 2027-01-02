import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseHash, planSearch } from "../search";
import { renderReference } from "./reference.mjs";

function source(suffix) {
  return ["README", "docs/api"]
    .map((name) =>
      readFileSync(
        new URL(`../../${name}${suffix}.md`, import.meta.url),
        "utf8",
      ),
    )
    .join("\n");
}

describe.each([
  ["ja", "", "../"],
  ["en", ".en", "../../"],
])("%s APIガイド", (language, suffix, root) => {
  const markdown = source(suffix);
  const html = renderReference(markdown, language);

  it.each([
    ["postal", "getAddress", "postal"],
    ["lite", "getAddress", "lite"],
    ["reverse", "getPostalCode", "reverse"],
    ["resolve", "resolvePostalCode", "reverse"],
    ["suggest", "suggest", "suggest"],
    ["normalize-postal", "normalizePostalCode", null],
    ["normalize-address", "normalizeAddressInput", null],
  ])("%s の目次・関数名・デモを対応付ける", (id, name, mode) => {
    const link = html.split(`<a href="#${id}" title="`)[1].split("</a>")[0];
    expect(link).toContain(`<code>${name}</code>`);
    if (id === "lite") expect(link).toContain("<small>lite</small>");
    const body = html.split(`<section id="${id}">`)[1].split("</section>")[0];
    expect(body).toContain(`<code>${name}(`);
    if (!mode) {
      expect(body).not.toContain('class="demo"');
      return;
    }
    const [, href, label] = body.match(
      /<a class="demo" href="([^"]+)">([^<]+)<\/a>/,
    );
    expect(href).toBe(`${root}#${mode}`);
    const demo = parseHash(href.slice(root.length));
    const search = planSearch(demo.mode, "", demo.lite, 0);
    expect(search.name).toBe(id === "reverse" ? "resolvePostalCode" : name);
    expect(search.path === "yubin/lite").toBe(id === "lite");
    if (search.name !== name) expect(label).toContain(search.name);
  });

  it("ガイドの非同期検索に全モジュールと中断の例を載せる", () => {
    const title =
      language === "ja" ? "ブラウザでの非同期検索" : "Async browser search";
    expect(html).toContain(`<a href="#async" title="${title}">${title}</a>`);
    const body = html.split('<section id="async">')[1].split("</section>")[0];
    for (const path of ["", "/lite", "/reverse", "/suggest"])
      expect(body).toContain(`<code>yubin/async${path}</code>`);
    expect(body).toContain("<code>Address | null</code>");
    expect(body).toContain("AbortController");
  });

  it("コード例に含まれるマーカーは無視する", () => {
    const sample = "\n```html\n<!-- docs:start -->\n```\n";
    expect(renderReference(markdown + sample, language)).toBe(html);
  });

  it.each([
    "- example\n  <!-- docs:postal -->",
    "> <!-- docs:extra -->",
    "<!-- docs:postal --> extra",
    "text <!-- docs:postal -->",
  ])("本文中の不正なマーカーを拒否する（%s）", (example) => {
    expect(() =>
      renderReference(`${markdown}\n\n${example}`, language),
    ).toThrow(`${language}: misplaced documentation marker`);
  });

  it.each([
    [/## (特徴|Features)\n/, "", "missing documentation heading: features"],
    [
      /## (特徴|Features)\n[\s\S]*?(?=<!-- docs:start -->)/,
      "## Title\n",
      "empty documentation section: features",
    ],
    [
      /## (特徴|Features)\n/,
      "### `getPostalCode(address: string): string`\n",
      "unexpected function signature for features",
    ],
    ["<!-- docs:features -->", "", "missing documentation marker: features"],
    ["<!-- docs:end -->", "", "missing documentation marker: end"],
    [
      "<!-- docs:usage -->",
      "<!-- docs:postal -->",
      "duplicate documentation marker: postal",
    ],
    [
      "<!-- docs:types -->",
      "<!-- docs:extra -->",
      "unknown documentation marker: extra",
    ],
    [
      "### `getPostalCode(",
      "### `resolvePostalCode(",
      "unexpected function signature for reverse",
    ],
  ])("不正なセクションを拒否する（%s）", (original, replacement, error) => {
    expect(() =>
      renderReference(markdown.replace(original, replacement), language),
    ).toThrow(`${language}: ${error}`);
  });
});
