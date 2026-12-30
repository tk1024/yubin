export type Mode = "postal" | "reverse" | "suggest";

export function parseHash(hash: string) {
  const mode: Mode =
    hash === "#reverse"
      ? "reverse"
      : hash === "#suggest"
        ? "suggest"
        : "postal";
  return { mode, lite: hash === "#lite" };
}

export function planSearch(
  mode: Mode,
  input: string,
  lite: boolean,
  offset: number,
) {
  switch (mode) {
    case "postal":
      return {
        mode,
        input,
        name: "getAddress",
        path: lite ? "yubin/lite" : "yubin",
      } as const;
    case "reverse":
      return {
        mode,
        input,
        name: "resolvePostalCode",
        path: "yubin/reverse",
      } as const;
    case "suggest":
      return {
        mode,
        input,
        name: "suggest",
        path: "yubin/suggest",
        page: { limit: 10, offset },
      } as const;
  }
}

export type Search = ReturnType<typeof planSearch>;

export function snippet(search: Search) {
  let args = JSON.stringify(search.input);
  if (search.mode === "suggest") {
    const { limit, offset } = search.page;
    args += `, {\n  limit: ${limit},\n  offset: ${offset},\n}`;
  }
  return `import { ${search.name} } from "${search.path}";\n\nconst result = ${search.name}(${args});`;
}

function timed<S extends Search, T>(search: S, lookup: () => T) {
  return () => {
    const start = performance.now();
    const value = lookup();
    const ms = performance.now() - start;
    return { ...search, value, ms };
  };
}

// 辞書のロード後、入力が変わっていないときだけ検索と計測を実行する。
export async function loadLookup(search: Search) {
  switch (search.mode) {
    case "postal": {
      const { getAddress } =
        search.path === "yubin/lite"
          ? await import("yubin/lite")
          : await import("yubin");
      return timed(search, () => getAddress(search.input));
    }
    case "reverse": {
      const { resolvePostalCode } = await import("yubin/reverse");
      return timed(search, () => resolvePostalCode(search.input));
    }
    case "suggest": {
      const { suggest } = await import("yubin/suggest");
      return timed(search, () => suggest(search.input, search.page));
    }
  }
}
export type SearchResult = ReturnType<Awaited<ReturnType<typeof loadLookup>>>;
