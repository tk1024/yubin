import { getAddress } from "yubin";
import { getAddress as getLiteAddress } from "yubin/lite";

export type Mode = "postal" | "reverse" | "suggest";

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

function measure<T>(lookup: () => T) {
  const start = performance.now();
  const value = lookup();
  return { value, ms: performance.now() - start };
}

// 辞書のロード後、入力が変わっていないときだけ検索と計測を実行する。
export async function loadLookup(search: Search) {
  switch (search.mode) {
    case "postal": {
      const lookup = search.path === "yubin/lite" ? getLiteAddress : getAddress;
      return () => ({ ...search, ...measure(() => lookup(search.input)) });
    }
    case "reverse": {
      const api = await import("yubin/reverse");
      return () => ({
        ...search,
        ...measure(() => api[search.name](search.input)),
      });
    }
    case "suggest": {
      const api = await import("yubin/suggest");
      return () => ({
        ...search,
        ...measure(() => api[search.name](search.input, search.page)),
      });
    }
  }
}
export type SearchResult = ReturnType<Awaited<ReturnType<typeof loadLookup>>>;
