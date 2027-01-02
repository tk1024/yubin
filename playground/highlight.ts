function tokenStyle(token: string, next: string) {
  if (token.startsWith("//")) return "comment";
  if (token.startsWith('"')) return next === ":" ? "key" : "str";
  if (/^(import|from|const|type|if|async|await|try|catch|new|let)$/.test(token))
    return "kw";
  if (/^(string$|boolean$|number$|[A-Z])/.test(token)) return "ts-type";
  if (next === "(") return "fn";
  if (next === ":" || next === "?") return "key";
  return "num";
}

export function highlightCode(node: HTMLElement, text: string) {
  node.replaceChildren();
  const pattern =
    /"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\b(?:import|from|const|type|if|async|await|try|catch|new|let|string|boolean|number|true|false|null|\d+|[A-Z]\w*)\b|\b\w+(?=\(|\??:)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const token = match[0];
    const end = match.index + token.length;
    node.append(
      text.slice(cursor, match.index),
      Object.assign(document.createElement("span"), {
        textContent: token,
        className: tokenStyle(token, text[end]),
      }),
    );
    cursor = end;
  }
  node.append(text.slice(cursor));
}
