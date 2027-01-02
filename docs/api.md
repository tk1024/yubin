# APIリファレンス

[README](../README.md) · [English](./api.en.md)

<!-- docs:usage -->
## 郵便番号から住所を調べる

```ts
import { getAddress } from "yubin";

// 標準郵便番号
const address = getAddress("150-0001");
// => {
//   source: "ken_all",
//   postalCode: "1500001",
//   prefecture: "東京都",
//   city: "渋谷区",
//   town: "神宮前",
//   ...
// }

// 事業所郵便番号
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

// 見つからない場合
const notFound = getAddress("0000000");
// => null
```

ハイフンあり/なし、全角数字、`〒` 付きなど、さまざまな入力形式に対応しています。

```ts
getAddress("1500001");      // OK
getAddress("150-0001");     // OK
getAddress("１５０ー０００１"); // OK
getAddress("〒150-0001");   // OK
```

## API

<!-- docs:postal -->
### `getAddress(postalCode: string): Address | null`

郵便番号から住所情報を取得します。

- 見つかった場合: `KenAllAddress | JigyosyoAddress`
- 見つからない場合: `null`
- 同一郵便番号が両データに存在する場合は事業所データを優先

<!-- docs:lite -->
### `getAddress(postalCode: string): LiteAddress | null` (`yubin/lite`)

住所の自動入力などで読み仮名が不要な場合は、`yubin/lite` から `getAddress` を読み込めます。

```ts
import { getAddress, type LiteAddress } from "yubin/lite";

const address: LiteAddress | null = getAddress("〒１５０-０００１");
// address?.town は "神宮前"
```

標準郵便番号では `prefectureKana`、`cityKana`、`townKana`、事業所個別番号では `companyNameKana` が返り値に含まれません。ほかの項目や入力形式、該当する住所がない場合に `null` を返す動作は通常版と同じです。

npm パッケージには両方の辞書が入ります。順引きに軽量版だけを使うと、ブラウザのバンドルから読み仮名の辞書（`kana.bin`）を除外できます。

<!-- docs:normalize-postal -->
### `normalizePostalCode(input: string): string | null`

郵便番号を正規化します（ハイフン除去・全角→半角変換・`〒` 除去）。
正規化後に7桁の数字でない場合は `null` を返します。

```ts
import { normalizePostalCode } from "yubin/normalize";

normalizePostalCode("〒１５０-０００１"); // "1500001"
normalizePostalCode("060-0001");     // "0600001"
normalizePostalCode("123-456");      // null
```

<!-- docs:normalize-address -->
### `normalizeAddressInput(input: string): string`

住所の入力を整えます。`yubin/normalize` から読み込むと、郵便番号の辞書を読み込まずに使えます。

```ts
import { normalizeAddressInput } from "yubin/normalize";

normalizeAddressInput("　東京都中央区晴海１－２－３　");
// => "東京都中央区晴海1-2-3"

normalizeAddressInput("花巻市十二丁目 第三ビル５０１号室");
// => "花巻市十二丁目 第三ビル501号室"
```

前後の空白を除き、全角数字を半角に変換します。`－`、`‐`、`−`、`ー` は両隣が数字のときだけ `-` に揃えます。
漢数字、異体字、住所の途中の空白は保持します。住所の補完や実在確認は行いません。
同じモジュールから `normalizePostalCode` も利用できます。

<!-- docs:suggest -->
### `suggest(input: string, options?: SuggestOptions): SuggestResult`

```ts
import { suggest } from "yubin/suggest";

const { items, hasMore } = suggest("中央区晴");
// items[0] は次の候補。hasMore は false。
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

- 「中央区」では全国の該当する区を返します。「中央区晴」のように町名を入力し始めると、該当する区の町名まで絞り込みます。
- 「晴海」では完全一致の「晴海」を先に、続いて「晴海町」「晴海台」などの前方一致を返します。同順位では元データの登録順です。丁目は町名にまとめます。
- 入力には `normalizeAddressInput` を適用します。空文字・空白だけの入力や該当なしの場合は `{ items: [], hasMore: false }` を返します。検索対象は町名までです。読み仮名や番地、郵便番号では検索できません。
- `limit` は取得件数の上限（既定20、1以上）、`offset` は先頭から読み飛ばす件数（既定0、0以上）です。範囲外の値や安全な整数以外を渡すと `RangeError` が発生します。

`SuggestOptions`、`SuggestResult`、`SuggestItem`、`SuggestLevel` も同じモジュールから型として読み込めます。`items` の各要素は次の情報を持ちます。

| フィールド | 内容 |
|---|---|
| `address` | 都道府県から始まる表示用住所 |
| `match` | 完全一致は `exact`、前方一致は `prefix` |
| `level` | 最後に一致した階層。下記の5つのフィールド名のいずれか |
| `prefecture`, `county`, `city`, `ward`, `town` | 都道府県、郡、市区町村、政令市の区、町名。該当しない欄は空文字。東京23区は `city` に入ります。 |

初めて空白以外の文字を入力したときに辞書を同期的に展開し、以後は再利用します。ブラウザで辞書の展開中も入力を受け付けるには、`yubin/async/suggest` を使います。

<!-- docs:reverse -->
### `getPostalCode(input: string, options?: ReverseOptions): string | null`

郵便番号を確定できた場合は7桁の文字列を、それ以外の場合は `null` を返します。

```ts
import { getPostalCode } from "yubin/reverse";

getPostalCode("中央区晴海");               // "1040053"
getPostalCode("東京都中央区晴海１－２－３"); // "1040053"
getPostalCode("函館市赤川");               // "0410805"
getPostalCode("晴海");                     // null
```

<!-- docs:resolve -->
### `resolvePostalCode(input: string, options?: ReverseOptions): PostalCodeResult`

一致した住所と郵便番号の候補を返します。番号が一つに決まらないときは、その理由も確認できます。

```ts
import { resolvePostalCode } from "yubin/reverse";

const result = resolvePostalCode("晴海");
// result.status は "ambiguous"
// result.codes は ["0540064", "1040053", "7390622"]（順不同）
if (result.status === "ambiguous") {
  console.log(result.candidates.map(c => [c.address, c.postalCode, c.condition]));
}
```

`getPostalCode` と `resolvePostalCode` は、サジェストの表示件数にかかわらず、入力の先頭から最も長く一致した地名の全候補を調べます。「晴海」に「晴海町」は含みません。

| `status` | 意味 | `postalCode` |
|---|---|---|
| `unique` | すべての候補から同じ番号に確定 | 7桁の文字列 |
| `ambiguous` | 同名の住所（`reason: "address"`）、町域内の条件（`"condition"`）、または同一住所・宛名の複数登録（`"office"`）で番号が分かれる | `null` |
| `notFound` | 空欄、または町名まで一致する候補がない | `null` |
| `unresolved` | 入力の一部が未解釈（`"unparsed"`）、対応する番号を確認できない候補がある（`"unmatched"`）、条件を判定できない（`"condition"`）、または指定した事業所名と住所が一致しない（`"office"`） | `null` |

`codes` は重複を除いた候補番号、`candidates` は住所・番号・日本郵便の括弧内の条件（条件なしは空文字）の一覧です。未解決のときは候補が1件でも自動入力を避けてください。`ReverseOptions`、`PostalCodeResult`、`PostalCandidate` を型として読み込めます。

- 「島田市牧之原254番地」は `4280049`、除外範囲の「島田市牧之原255番地」は `4270108` です。「島田市牧之原255」のように単位が不明なら判定を保留します。
- 数字で明示した丁目・番地の一部の範囲、列挙、除外条件に対応します。住所の実在や番地の有効性の検証は行いません。「以下に掲載がない場合」の番号で未知の町名を補いません。
- `yubin/reverse` はサジェストと全国辞書を共有し、日本郵便の表記を補う索引と都道府県別の番号・条件を使います。初回に索引を同期展開し、番号・条件は必要な都道府県から順に展開します。

<!-- docs:offices -->
### ビルの階別番号と事業所個別番号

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
// result.status は "ambiguous"、候補は "0608612" と "0608766"
```

- 階別番号は、日本郵便に登録された町域・ビル名に続けて階を指定します。`3階`、`３Ｆ`、`（３階）` などを照合します。地階や「階層不明」を明示した場合は対応する番号を調べます。階の省略や部屋番号から階数を推定することはありません。
- 事業所個別番号は、市区町村から始まる登録住所と正式な宛名の両方が一致した場合に候補になります。都道府県は省略できます。私書箱番号やビル名が住所に登録されている場合は、それらも入力してください。事業所名内の空白は無視し、法人格や支店名は照合に使います。
- 住所と宛名をまとめる場合は、最初の空白が区切りです。別々の欄から受け取る場合は `companyName` を指定できます。指定した事業所が見つからない場合は標準番号で補わず、`getPostalCode` は `null` を返します。
- `candidates` の各候補には、標準番号なら `source: "ken_all"`、事業所なら `source: "jigyosyo"` と登録名の `companyName` が入ります。

<!-- docs:regions -->
### 地域によって異なる住所の表記

逆引きでは、次のように住所の前後関係を使って番号を絞ります。これらの処理で `normalizeAddressInput` の返り値やサジェストの表示名は変わりません。

| 入力例 | 判定 |
|---|---|
| 京都市中京区亀屋町 | 通り名がないので5候補 |
| 京都市中京区釜座通竹屋町下る亀屋町 | `6040094` |
| 京都市中京区堺町通夷川下る亀屋町 | `6040811` |
| 河東郡士幌町士幌西1条／1線 | 1条は `0801218`、1線は `0801219`。数字だけでは確定しません |
| 札幌市中央区北1条西19丁目／20丁目 | 19丁目は `0600001`、20丁目は `0640821` |
| 青森市大字駒込字月見野／青森市駒込月見野 | どちらも `0300954`。親町域を含まない「青森市月見野」は `0300958` |

京都市では区・町名と通り名の組み合わせを照合します。北海道では、全国町字マスターと日本郵便の表記を照合できる場合に「北一条西」と「北1条西」を同じ町域として扱います。大字・字の省略は登録された親町域と小字の関係を使い、「十文字」などの地名は保持します。

このほか、金沢市の町字マスターに収録された「浅野本町ロ」のような表記や、市名の「宝塚市」「塩釜市」に対応します。全国の漢数字や異体字を一律に変換する処理は行いません。

<!-- docs:async -->
## ブラウザでの非同期検索

非同期版は辞書の展開と検索を Web Worker で実行するため、初回の検索中も画面を操作できます。各検索関数は `Promise` を返し、`await` すると同期版と同じ結果が得られます。

| モジュール | 関数 | `await` した結果の型 |
|---|---|---|
| `yubin/async` | `getAddress` | `Address \| null` |
| `yubin/async/lite` | `getAddress` | `LiteAddress \| null` |
| `yubin/async/suggest` | `suggest` | `SuggestResult` |
| `yubin/async/reverse` | `getPostalCode` | `string \| null` |
| `yubin/async/reverse` | `resolvePostalCode` | `PostalCodeResult` |

各モジュールは最初の検索または `preload()` で専用の Worker を起動し、次の検索でも再利用します。次の例では、住所欄にフォーカスした時点で辞書の展開を始め、入力が変わるたびに前の検索を取り消します。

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

- どの検索関数でも第2引数に `{ signal }` を渡せます。`abort()` で待機中の検索を取り消し、すでに計算中なら結果を破棄します。いずれも `Promise` は `signal.reason` で拒否されます。
- `preload(): Promise<void>` は辞書の準備が済むと完了します。地域や入力の先頭文字に応じた処理は初回の検索時に行います。
- `terminate(): void` はそのモジュールの Worker を終了します。処理中や待機中の呼び出しは `AbortError` で失敗し、次に使うときは新しい Worker が起動します。

非同期版はブラウザ向けの ESM です。`new Worker(new URL(..., import.meta.url), { type: "module" })` に対応したバンドラーを使ってください。Worker を起動できない環境では検索と `preload()` が失敗します。Node.js では同期版を使ってください。

Vite では開発時も本番ビルドでも追加設定は不要です。esbuild 単体では Worker もエントリに指定し、たとえばサジェストなら `node_modules/yubin/dist/async/yubin-suggest.worker.mjs` を同名で呼び出し側の ESM ファイルと同じディレクトリに出力します。

初回は Worker と辞書を読み込みます。以降はその Worker が動いている間、オフラインで検索できます。モジュールごとに専用の Worker を使うため、複数の機能を使う場合は共通の辞書をそれぞれが展開します。

<!-- docs:types -->
## 住所の型

```ts
type KenAllAddress = {
  source: "ken_all";
  postalCode: string;        // 郵便番号（7桁）
  oldPostalCode: string;     // 旧郵便番号（5文字、末尾は空白埋め）
  jisCode: string;           // 全国地方公共団体コード
  prefecture: string;        // 都道府県名
  prefectureKana: string;    // 都道府県名カナ
  city: string;              // 市区町村名
  cityKana: string;          // 市区町村名カナ
  town: string;              // 町域名
  townKana: string;          // 町域名カナ
  multiPostalCode: boolean;  // 一町域が二以上の郵便番号で表される
  koazabanchi: boolean;      // 小字毎に番地が起番されている町域
  chome: boolean;            // 丁目を有する町域
  multiTown: boolean;        // 一つの郵便番号で二以上の町域を表す
};

type JigyosyoAddress = {
  source: "jigyosyo";
  postalCode: string;        // 郵便番号（7桁）
  oldPostalCode: string;     // 旧郵便番号（5文字、末尾は空白埋め）
  jisCode: string;           // 全国地方公共団体コード
  prefecture: string;        // 都道府県名
  city: string;              // 市区町村名
  town: string;              // 町域名
  streetAddress: string;     // 小字名・丁目・番地
  companyName: string;       // 事業所名
  companyNameKana: string;   // 事業所名カナ
  postOffice: string;        // 取扱局
  codeType: 0 | 1;           // 0=大口事業所, 1=私書箱
};

type Address = KenAllAddress | JigyosyoAddress;
```

<!-- docs:data -->
## データの出典

[日本郵便](https://www.post.japanpost.jp/zipcode/)が無償公開している以下のデータを使用しています。

| ファイル | 内容 |
|---|---|
| utf_ken_all.csv | 標準郵便番号（約12万件） |
| JIGYOSYO.CSV | 事業所個別郵便番号（約2万件） |

サジェストにはデジタル庁の[全国町字マスター](https://dataset.address-br.digital.go.jp/datasets/b80e77a0e2d24e5692be4af885eb3de7/about)を使います。加工した辞書を含むアプリなどを再配布する際は、出典と利用条件の表示を維持してください。

最新のデータを使うには、パッケージを更新してください。

<!-- docs:end -->
### バイナリ辞書の読み込み

Node.js では各機能を初めて使うときに対応する `.bin` を同期的に読み込みます。サーバー用にバンドルする場合は `yubin` とそのサブパスを外部依存として扱い、パッケージごと配置してください。

ブラウザではバンドラーが辞書を JavaScript に埋め込みます。実行時に辞書の URL へ通信する必要はありません。バイナリのインポート（`with { type: "bytes" }`）か、Vite の `?url&inline` に対応するバンドラーが必要です。バンドル時に Base64 へ変換される場合があるため、インストール容量の削減率とブラウザの転送量の削減率は異なります。

出典とデータごとの利用条件は [DATA-LICENSES.md](../DATA-LICENSES.md) に記載しています。

[開発者向けガイド](./development.md)
