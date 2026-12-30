export type Mode = "postal" | "reverse" | "suggest";

export function parseHash(hash: string) {
  const name = hash.slice(1);
  const mode: Mode = name === "reverse" || name === "suggest" ? name : "postal";
  return { mode, lite: name === "lite" };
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
        path: "yubin/async/suggest",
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
  return `import { ${search.name} } from "${search.path}";\n\nconst result = ${search.mode === "suggest" ? "await " : ""}${search.name}(${args});`;
}

function timed<S extends Search, T>(
  search: S,
  lookup: (signal?: AbortSignal) => T,
) {
  return async (signal?: AbortSignal) => {
    const start = performance.now();
    const value = await lookup(signal);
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
      const { preload, suggest } = await import("yubin/async/suggest");
      await preload();
      return timed(search, (signal) =>
        suggest(search.input, { ...search.page, signal }),
      );
    }
  }
}
export type SearchResult = Awaited<
  ReturnType<Awaited<ReturnType<typeof loadLookup>>>
>;
