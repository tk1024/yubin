# API reference

[README](../README.en.md) · [日本語](./api.md)

<!-- docs:usage -->
## Look up an address by postal code

```ts
import { getAddress } from "yubin";

// Standard postal code
const address = getAddress("150-0001");
// => {
//   source: "ken_all",
//   postalCode: "1500001",
//   prefecture: "東京都",
//   city: "渋谷区",
//   town: "神宮前",
//   ...
// }

// Postal code assigned to an organization
const biz = getAddress("060-8621");
// => {
//   source: "jigyosyo",
//   postalCode: "0608621",
//   prefecture: "北海道",
//   city: "札幌市中央区",
//   town: "北一条西",
//   companyName: "株式会社　日本経済新聞社　札幌支社",
//   ...
// }

// No match
const notFound = getAddress("0000000");
// => null
```

Postal codes can include a hyphen, full-width digits, or the Japanese postal mark (`〒`).

```ts
getAddress("1500001");      // OK
getAddress("150-0001");     // OK
getAddress("１５０ー０００１"); // OK
getAddress("〒150-0001");   // OK
```

## API

<!-- docs:postal -->
### `getAddress(postalCode: string): Address | null`

Looks up a Japanese address by postal code. Returns a `KenAllAddress` for a standard postal code, a `JigyosyoAddress` for a code assigned to an organization, or `null` if the lookup finds no match. If a code appears in both datasets, the organization record takes precedence.

<!-- docs:lite -->
### `getAddress(postalCode: string): LiteAddress | null` (`yubin/lite`)

For forms that only need the written address, import `getAddress` from `yubin/lite`.

```ts
import { getAddress, type LiteAddress } from "yubin/lite";

const address: LiteAddress | null = getAddress("〒１５０-０００１");
// address?.town is "神宮前"
```

The lightweight version omits `prefectureKana`, `cityKana` and `townKana` for standard postal codes and `companyNameKana` for organizations. It accepts the same input formats, returns the same remaining fields and returns `null` when there is no match.

The npm package includes both dictionaries. Using only the lightweight version for address lookup keeps the kana dictionary (`kana.bin`) out of your browser bundle.

<!-- docs:normalize-postal -->
### `normalizePostalCode(input: string): string | null`

Removes hyphens and `〒` and converts full-width digits to ASCII. Returns `null` unless the result is exactly seven digits.

```ts
import { normalizePostalCode } from "yubin/normalize";

normalizePostalCode("〒１５０-０００１"); // "1500001"
normalizePostalCode("060-0001");     // "0600001"
normalizePostalCode("123-456");      // null
```

<!-- docs:normalize-address -->
### `normalizeAddressInput(input: string): string`

Import this function from `yubin/normalize` to clean up address input without loading the postal code dictionary.

```ts
import { normalizeAddressInput } from "yubin/normalize";

normalizeAddressInput("　東京都中央区晴海１－２－３　");
// => "東京都中央区晴海1-2-3"

normalizeAddressInput("花巻市十二丁目 第三ビル５０１号室");
// => "花巻市十二丁目 第三ビル501号室"
```

The function trims leading and trailing whitespace and converts full-width digits to ASCII. It replaces `－`, `‐`, `−` and `ー` with `-` only between digits. It preserves kanji numerals, variant characters and internal spaces. It does not complete addresses or check whether they exist.

The same module also exports `normalizePostalCode`.

<!-- docs:suggest -->
### `suggest(input: string, options?: SuggestOptions): SuggestResult`

```ts
import { suggest } from "yubin/suggest";

const { items, hasMore } = suggest("中央区晴");
// The first item is shown below. hasMore is false.
// {
//   address: "東京都中央区晴海", level: "town", match: "prefix",
//   prefecture: "東京都", county: "", city: "中央区", ward: "", town: "晴海"
// }

const first = suggest("中央区", { limit: 5 });
if (first.hasMore) {
  const next = suggest("中央区", { limit: 5, offset: first.items.length });
  console.log(next.items.map(item => item.address));
}
```

- `中央区` returns matching wards across Japan. Start typing a town name, as in `中央区晴`, to narrow the results to towns in those wards.
- `晴海` returns exact matches first, followed by prefix matches such as `晴海町` and `晴海台`. Ties follow the order of the source data. Suggestions group numbered districts (chōme) by town.
- `suggest` applies `normalizeAddressInput` and returns `{ items: [], hasMore: false }` for blank input or no matches. Searches cover addresses down to the town level and exclude phonetic readings, lot numbers and postal codes.
- `limit` sets the maximum number of results (default 20, minimum 1). `offset` skips the first results (default 0, minimum 0). Both must be safe integers within range or the function throws a `RangeError`.

You can import the types `SuggestOptions`, `SuggestResult`, `SuggestItem` and `SuggestLevel` from `yubin/suggest`. Each entry in `items` has the following fields.

| Field | Description |
|---|---|
| `address` | Full display address starting with the prefecture |
| `match` | `exact` for an exact match or `prefix` for a prefix match |
| `level` | The most specific matching level, given by one of the five field names below |
| `prefecture`, `county`, `city`, `ward`, `town` | Prefecture, district, municipality, ward of a designated city and town. Unused fields contain an empty string. Tokyo’s 23 special wards appear in `city`. |

The first nonblank query decompresses the dictionary synchronously. Later queries reuse it. To keep the browser responsive during decompression, use `yubin/async/suggest`.

<!-- docs:reverse -->
### `getPostalCode(input: string, options?: ReverseOptions): string | null`

Returns a seven-digit postal code if the address identifies one code, or `null` otherwise.

```ts
import { getPostalCode } from "yubin/reverse";

getPostalCode("中央区晴海");               // "1040053"
getPostalCode("東京都中央区晴海１－２－３"); // "1040053"
getPostalCode("函館市赤川");               // "0410805"
getPostalCode("晴海");                     // null
```

<!-- docs:resolve -->
### `resolvePostalCode(input: string, options?: ReverseOptions): PostalCodeResult`

Returns the matching addresses, candidate postal codes and the reason a lookup could not identify a single code.

```ts
import { resolvePostalCode } from "yubin/reverse";

const result = resolvePostalCode("晴海");
// result.status is "ambiguous"
// result.codes contains ["0540064", "1040053", "7390622"] in any order
if (result.status === "ambiguous") {
  console.log(result.candidates.map(c => [c.address, c.postalCode, c.condition]));
}
```

Both functions consider every candidate for the longest place name that matches the start of the input, regardless of the suggestion limit. For example, a lookup for `晴海` excludes `晴海町`.

| `status` | Meaning | `postalCode` |
|---|---|---|
| `unique` | All candidates resolve to the same code. | Seven-digit string |
| `ambiguous` | Multiple codes match because places share a name (`reason: "address"`), different rules apply within a town (`"condition"`), or the same address and recipient have multiple registrations (`"office"`). | `null` |
| `notFound` | The input is blank or no candidate matches down to the town level. | `null` |
| `unresolved` | Part of the input could not be parsed (`"unparsed"`), a candidate lacks a confirmed code (`"unmatched"`), a rule could not be evaluated (`"condition"`), or the organization and address do not match (`"office"`). | `null` |

`codes` lists distinct candidate postal codes. Each entry in `candidates` includes the address, postal code and any condition Japan Post lists in parentheses. An empty string means there is no condition. Only autofill a postal code when `status` is `"unique"`, even if the result lists only one candidate. The module exports the types `ReverseOptions`, `PostalCodeResult` and `PostalCandidate`.

- `島田市牧之原254番地` resolves to `4280049`. Lot 255 falls under an exclusion, so `島田市牧之原255番地` resolves to `4270108`. Without a unit, as in `島田市牧之原255`, the number remains unresolved.
- The lookup handles some ranges, lists and exclusions for explicitly numbered chōme and lots. It does not validate addresses or lot numbers. It never assigns an unknown town the catch-all code for unlisted areas (`以下に掲載がない場合`).
- `yubin/reverse` shares the nationwide dictionary with suggestions. It also uses an index of alternative address forms and a set of postal codes and rules per prefecture. It decompresses the index synchronously on first use and loads each prefecture’s codes and rules as needed.

<!-- docs:offices -->
### Floor-specific codes and organization codes

```ts
import { getPostalCode, resolvePostalCode } from "yubin/reverse";

getPostalCode("仙台市青葉区中央アエル1階");  // "9806101"
getPostalCode("仙台市青葉区中央アエル２Ｆ"); // "9806102"
getPostalCode("仙台市青葉区中央アエル地階"); // "9806190"
getPostalCode("仙台市青葉区中央アエル");     // null

const address = "札幌市中央区北1条西2丁目";
getPostalCode(address);                              // "0600001"
getPostalCode(address, { companyName: "札幌市役所" }); // "0608611"
getPostalCode("札幌市中央区北1条西2丁目 札幌市役所");  // "0608611"

const result = resolvePostalCode("札幌市中央区南三条西11丁目 札幌市中央区役所");
// result.status is "ambiguous". The possible codes are "0608612" and "0608766".
```

- For a floor-specific code, append the floor to the town and building name registered with Japan Post. Accepted formats include `3階`, `３Ｆ` and `（３階）`. Explicit basement or unknown-floor designations (`地階` or `階層不明`) trigger a lookup for the corresponding code. The lookup never infers a floor from a room number or an omitted floor.
- Organization codes require both the registered address and the official recipient name. You can start with the municipality and omit the prefecture. Include the PO box number or building name if it appears in the registered address. Matching ignores spaces in the organization name but considers legal designations and branch names.
- When you pass the address and recipient together, the first space separates them. For separate form fields, pass `companyName` in the options. If the specified organization does not match, `getPostalCode` returns `null` without falling back to the standard code.
- Standard candidates have `source: "ken_all"`. Organization candidates have `source: "jigyosyo"` and the registered `companyName`.

<!-- docs:regions -->
### Regional address formats

Reverse lookup uses the surrounding address components to distinguish similar place names. These rules leave the output of `normalizeAddressInput` and the display names in suggestions unchanged.

| Input | Result |
|---|---|
| 京都市中京区亀屋町 | Five candidates without a street name |
| 京都市中京区釜座通竹屋町下る亀屋町 | `6040094` |
| 京都市中京区堺町通夷川下る亀屋町 | `6040811` |
| 河東郡士幌町士幌西1条 / 1線 | `0801218` for 1条 and `0801219` for 1線. The number alone is insufficient. |
| 札幌市中央区北1条西19丁目 / 20丁目 | `0600001` for 19丁目 and `0640821` for 20丁目 |
| 青森市大字駒込字月見野 / 青森市駒込月見野 | Both resolve to `0300954`. Without the parent area, 青森市月見野 resolves to `0300958`. |

In Kyoto, the lookup combines the ward and town with the street name. In Hokkaido, it treats `北一条西` and `北1条西` as the same town when the national address register and Japan Post data support the match. It uses registered parent and subdivision relationships to handle omitted `大字` and `字` markers while preserving place names such as `十文字`.

The lookup also recognizes forms such as `浅野本町ロ` in Kanazawa’s town register and city name variants such as `宝塚市` and `塩釜市`. It applies these rules locally and preserves other kanji numerals and variant characters.

<!-- docs:async -->
## Async browser search

The async modules decompress dictionaries and run searches in a Web Worker to keep the page responsive during the first lookup. Each search function returns a `Promise` that resolves to the same result as its synchronous counterpart.

| Module | Function | Result after `await` |
|---|---|---|
| `yubin/async` | `getAddress` | `Address \| null` |
| `yubin/async/lite` | `getAddress` | `LiteAddress \| null` |
| `yubin/async/suggest` | `suggest` | `SuggestResult` |
| `yubin/async/reverse` | `getPostalCode` | `string \| null` |
| `yubin/async/reverse` | `resolvePostalCode` | `PostalCodeResult` |

Each module starts its own worker on the first search or call to `preload()` and reuses it for later searches. This example starts decompressing the dictionary when the address field receives focus and cancels the previous search when the input changes.

```ts
import { preload, suggest } from "yubin/async/suggest";

const input = document.querySelector<HTMLInputElement>("#address")!;
input.addEventListener("focus", () => preload().catch(console.error), {
  once: true,
});

let previous: AbortController | undefined;
input.addEventListener("input", async () => {
  previous?.abort();
  previous = new AbortController();
  const { signal } = previous;
  try {
    const { items } = await suggest(input.value, { limit: 5, signal });
    console.log(items);
  } catch (error) {
    if (!signal.aborted) console.error(error);
  }
});
```

- Every search function accepts `{ signal }` as its second argument. Calling `abort()` cancels a queued search or discards its result if the worker has already started processing it. In either case, the promise rejects with `signal.reason`.
- `preload(): Promise<void>` resolves when the dictionary is ready. Some preparation still happens on the first search for a region or initial character.
- `terminate(): void` stops that module’s worker and rejects pending calls with `AbortError`. The next call starts a new worker.

These ES modules require a browser and a bundler that supports `new Worker(new URL(..., import.meta.url), { type: "module" })`. Searches and `preload()` reject if the worker cannot start. Use the synchronous API in Node.js.

Vite handles workers in development and production without additional configuration. With esbuild alone, include the worker as a separate entry point. For suggestions, bundle `node_modules/yubin/dist/async/yubin-suggest.worker.mjs` alongside the client ES module and preserve the worker filename.

The first call loads the worker and its dictionaries. Subsequent searches work offline while that worker is running. Each module uses a dedicated worker, so different modules decompress shared dictionaries separately.

<!-- docs:types -->
## Address types

```ts
type KenAllAddress = {
  source: "ken_all";
  postalCode: string;        // Postal code (7 digits)
  oldPostalCode: string;     // Old postal code (5 characters, padded on the right with spaces)
  jisCode: string;           // Local government code
  prefecture: string;        // Prefecture
  prefectureKana: string;    // Prefecture in kana
  city: string;              // Municipality
  cityKana: string;          // Municipality in kana
  town: string;              // Town
  townKana: string;          // Town in kana
  multiPostalCode: boolean;  // The town has multiple postal codes
  koazabanchi: boolean;      // Lot numbering restarts in each subdivision (koaza)
  chome: boolean;            // The town is divided into chōme
  multiTown: boolean;        // The postal code covers multiple towns
};

type JigyosyoAddress = {
  source: "jigyosyo";
  postalCode: string;        // Postal code (7 digits)
  oldPostalCode: string;     // Old postal code (5 characters, padded on the right with spaces)
  jisCode: string;           // Local government code
  prefecture: string;        // Prefecture
  city: string;              // Municipality
  town: string;              // Town
  streetAddress: string;     // Subdivision, chōme and lot number
  companyName: string;       // Organization name
  companyNameKana: string;   // Organization name in kana
  postOffice: string;        // Serving post office
  codeType: 0 | 1;           // 0 = large-volume recipient, 1 = PO box
};

type Address = KenAllAddress | JigyosyoAddress;
```

<!-- docs:data -->
## Data Source

[Japan Post](https://www.post.japanpost.jp/zipcode/) provides the following datasets free of charge.

| File | Contents |
|---|---|
| utf_ken_all.csv | Standard postal codes (about 120,000 records) |
| JIGYOSYO.CSV | Business-specific postal codes (about 20,000 records) |

Address suggestions use the Digital Agency’s [nationwide town and locality register](https://dataset.address-br.digital.go.jp/datasets/b80e77a0e2d24e5692be4af885eb3de7/about). If you redistribute an application or other software that includes the processed dictionaries, retain the attribution and terms of use.

Upgrade the package to get updated data.

<!-- docs:end -->
### Loading binary dictionaries

In Node.js, each feature loads its `.bin` files synchronously on first use. If you bundle your server code, mark `yubin` and its subpaths as external dependencies and deploy the entire package alongside the bundle.

For browsers, the bundler embeds the dictionaries in JavaScript. No separate request for a dictionary URL is needed at runtime. Use a bundler that supports binary imports (`with { type: "bytes" }`) or Vite’s `?url&inline`. Bundlers may encode the data as Base64, so the reduction in browser transfer size can differ from the reduction in installed size.

See [DATA-LICENSES.md](../DATA-LICENSES.md) for the sources and terms of use for each dataset.

[Contributor guide](./development.en.md)
