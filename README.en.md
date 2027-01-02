<h1 align="center"><img src="./playground/logo.svg" alt="" width="48" height="48"><br>yubin</h1>

<p align="center">Look up Japanese addresses and postal codes in either direction, or suggest addresses as you type.</p>

[日本語](./README.md) · **English** &nbsp; · &nbsp; [Documentation](https://tk1024.github.io/yubin/docs/en/) · [Playground](https://tk1024.github.io/yubin/) · [npm](https://www.npmjs.com/package/yubin)

<!-- docs:features -->
## Features

- **TypeScript-native** — Written in TypeScript with type definitions for inputs and results.
- **Offline search** — Bundled data keeps queries local. No API key or external service is required.
- **Compact dictionaries** — Compressed binary dictionaries keep bundle sizes down. Synchronous reverse lookup and suggestions share one nationwide address index.
- **Modular imports** — Import only the features you use. For postal code lookup without kana readings, use `yubin/lite`.
- **Synchronous API** — Get results directly in Node.js and browsers.
- **Asynchronous API** — Keep the browser responsive while a Web Worker decompresses dictionaries and runs searches.
- **Japanese address formats** — Reverse lookup accounts for Kyoto street names, Hokkaido’s 条 and 線, and floor-specific postal codes.
- **Ambiguous addresses** — Inspect candidate postal codes and the reason a lookup could not identify a single match.

<!-- docs:start -->
## Quick start

Install `yubin` and import the functions you need.

```bash
npm install yubin
```

```ts
import { getAddress } from "yubin";
import { getPostalCode } from "yubin/reverse";
import { suggest } from "yubin/suggest";

getAddress("150-0001")?.town;       // "神宮前"
getPostalCode("大阪市北区梅田");    // "5300001"
suggest("中央区", { limit: 5 }).items;
```

For asynchronous address suggestions as you type in a browser, use `yubin/async/suggest`.

```ts
import { suggest } from "yubin/async/suggest";

const { items } = await suggest("中央区", { limit: 5 });
```

<!-- docs:demo -->
<details open>
<summary>Look up an address by postal code (150-0001)</summary>

[![Look up an address by postal code (150-0001)](./docs/postal.gif)](https://tk1024.github.io/yubin/#postal)

</details>

<details>
<summary>Find a postal code by address (大阪市北区梅田)</summary>

[![Find a postal code by address (大阪市北区梅田)](./docs/reverse.gif)](https://tk1024.github.io/yubin/#reverse)

</details>

<details>
<summary>Narrow down address suggestions (中央区 → 中央区日本橋本)</summary>

[![Narrow down address suggestions (中央区 → 中央区日本橋本)](./docs/suggest.gif)](https://tk1024.github.io/yubin/#suggest)

</details>

<!-- docs:sizes -->
## Bundle size

| Synchronous module | Minified | gzip |
|---|---:|---:|
| `yubin` | 1,188 KB | 881 KB |
| `yubin/lite` | 1,048 KB | 776 KB |
| `yubin/normalize` | 504 B | 362 B |
| `yubin/suggest` | 536 KB | 391 KB |
| `yubin/reverse` | 1,347 KB | 1,000 KB |
| All synchronous modules | 2,097 KB | 1,563 KB |

Approximate browser bundle sizes. Synchronous modules bundled together share a single copy of each dictionary.
For `yubin/async/suggest`, the client is about 0.7 KB gzipped. The first lookup brings the total to about 392 KB, including the worker and dictionary.

<!-- docs:links -->
[API reference](./docs/api.en.md) · [Contributor guide](./docs/development.en.md)

## License

Code is licensed under [MIT](./LICENSE). For data from Japan Post and the Digital Agency, see the [attribution and redistribution terms](./DATA-LICENSES.md).
