// 各ページに静的なヘッダーを出力し、JavaScript の読み込み前から移動できるようにする。
const icons = {
  playground: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  docs: '<path d="M12 5Q7 2 2 4v15q5-2 10 1 5-3 10-1V4Q17 2 12 5v15"/>',
  how: '<path d="M3 5h.2M8 5h13M3 12h.2M8 12h13M3 19h.2M8 19h13"/>',
  language:
    '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.1" ry="9.5"/><path d="M2.5 12h19"/>',
  github:
    '<path d="M12 .8a11.5 11.5 0 0 0-3.64 22.4c.57.1.78-.25.78-.55v-2.14c-3.2.69-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.16.08 1.77 1.18 1.77 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .96-.31 3.16 1.18a11 11 0 0 1 5.76 0c2.19-1.49 3.15-1.18 3.15-1.18.63 1.58.24 2.75.12 3.04a4.42 4.42 0 0 1 1.17 3.09c0 4.41-2.68 5.38-5.24 5.67.42.36.78 1.06.78 2.14v3.16c0 .3.21.66.79.55A11.5 11.5 0 0 0 12 .8Z"/>',
};

export function renderHeader(page, en) {
  const root = page === "playground" ? "./" : en ? "../../" : "../";
  const locale = en ? "en/" : "";

  function link(id, title, href, attrs = "") {
    const active = id === page ? 'aria-current="page"' : "";
    const fill = id === "github" ? 'fill="currentColor"' : "";
    return `<a href="${href}" aria-label="${title}" title="${title}" ${active} ${attrs}>
      <svg aria-hidden="true" viewBox="0 0 24 24" ${fill}>${icons[id]}</svg>
      <span>${title}</span>
    </a>`;
  }

  const language = en ? "ja" : "en";
  return `<header><div class="wrap top">
    <a class="brand" href="${root}"><img width="34" height="34" alt="" src="${root}logo.svg">yubin</a>
    <nav aria-label="${en ? "Main navigation" : "メインメニュー"}">
      ${link("playground", "Playground", root, 'class="playground-link"')}
      ${link("docs", en ? "Documentation" : "ドキュメント", `${root}docs/${locale}`)}
      ${link("how", en ? "How it works" : "検索の仕組み", `${root}how-it-works/${locale}`)}
      ${page === "playground" ? "" : link("language", en ? "日本語" : "English", en ? "../" : "./en/", `id="language" hreflang="${language}" lang="${language}"`)}
      ${link("github", "GitHub", "https://github.com/tk1024/yubin", 'target="_blank" rel="noopener noreferrer"')}
    </nav>
  </div></header>`;
}
