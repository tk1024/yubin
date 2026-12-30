import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
    expect(body).toContain(`class="demo" href="${root}#${mode}"`);
    if (id === "reverse") {
      expect(body).toMatch(/<a class="demo"[^>]*>[^<]*resolvePostalCode/);
    }
  });

  it("コード例に含まれるマーカーは無視する", () => {
    const sample = "\n```html\n<!-- docs:start -->\n```\n";
    expect(renderReference(markdown + sample, language)).toBe(html);
  });

  it.each([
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
