# yubin

Japanese postal code lookup, reverse lookup and address suggestions. Offline, sync API. Node.js / browser.

- 住所から標準郵便番号や事業所個別番号を逆引き。番号を絞り切れない場合は候補を取得可能
- 順引きは標準郵便番号（ken_all）と事業所個別郵便番号（JIGYOSYO）の両方に対応
- 都道府県・郡・市区町村・区・町名の先頭から全国の住所候補を検索
- 同期 API — `await` 不要
- Node.js / ブラウザ両対応
- データは npm パッケージに同梱（オフライン動作）

## Install

```bash
npm install yubin
```

## Usage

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
//   companyName: "日本経済新聞社　北海道支社",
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

### `getAddress(postalCode: string): Address | null`

郵便番号から住所情報を取得します。

- 見つかった場合: `KenAllAddress | JigyosyoAddress`
- 見つからない場合: `null`
- 同一郵便番号が両データに存在する場合は事業所データを優先

### 読み仮名を省いた順引き（`yubin/lite`）

住所の自動入力などで読み仮名が不要な場合は、`yubin/lite` から `getAddress` を読み込めます。

```ts
import { getAddress, type LiteAddress } from "yubin/lite";

const address: LiteAddress | null = getAddress("〒１５０-０００１");
// address?.town は "神宮前"
```

標準郵便番号では `prefectureKana`、`cityKana`、`townKana`、事業所個別番号では `companyNameKana` が返り値に含まれません。ほかの項目や入力形式、該当する住所がない場合に `null` を返す動作は通常版と同じです。

npm パッケージには両方の辞書が入ります。順引きに軽量版だけを使うと、ブラウザのバンドルから読み仮名の辞書（`kana.bin`）を除外できます。

### `normalizePostalCode(input: string): string | null`

郵便番号を正規化します（ハイフン除去・全角→半角変換・`〒` 除去）。
正規化後に7桁の数字でない場合は `null` を返します。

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

### `suggest(input: string, options?: SuggestOptions): SuggestResult`

`yubin/suggest` から全国の住所を町名まで検索できます。検索時の通信は不要です。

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
- 入力には `normalizeAddressInput` を適用します。空文字・空白だけの入力や該当なしの場合は `{ items: [], hasMore: false }` を返します。読み仮名や番地、郵便番号の検索には対応していません。
- `limit` は取得件数の上限（既定20、1以上）、`offset` は先頭から読み飛ばす件数（既定0、0以上）です。範囲外の値や安全な整数以外を渡すと `RangeError` が発生します。

`SuggestOptions`、`SuggestResult`、`SuggestItem`、`SuggestLevel` も同じモジュールから型として読み込めます。`items` の各要素は次の情報を持ちます。

| フィールド | 内容 |
|---|---|
| `address` | 都道府県から始まる表示用住所 |
| `match` | 完全一致は `exact`、前方一致は `prefix` |
| `level` | 最後に一致した階層。下記の5つのフィールド名のいずれか |
| `prefecture`, `county`, `city`, `ward`, `town` | 都道府県、郡、市区町村、政令市の区、町名。該当しない欄は空文字。東京23区は `city` に入ります。 |

パッケージには順引き・サジェスト・逆引きの辞書が入ります。`yubin` や `yubin/normalize` だけを使う場合、サジェスト辞書は読み込まれません。`yubin/suggest` の JavaScript は辞書を含めて約4.6 MB（通信圧縮前、データにより変動）です。初めて空白以外の文字を入力したときに辞書を同期的に展開し、以後は再利用します。ブラウザで初回の入力時に画面が止まる場合は、Web Worker 内での実行を検討してください。

### 住所から郵便番号を取得する

```ts
import { getPostalCode, resolvePostalCode } from "yubin/reverse";

getPostalCode("中央区晴海");               // "1040053"
getPostalCode("東京都中央区晴海１－２－３"); // "1040053"
getPostalCode("函館市赤川");               // "0410805"
getPostalCode("晴海");                     // null

const result = resolvePostalCode("晴海");
// result.status は "ambiguous"
// result.codes は ["0540064", "1040053", "7390622"]（順不同）
if (result.status === "ambiguous") {
  console.log(result.candidates.map(c => [c.address, c.postalCode, c.condition]));
}
```

`getPostalCode(input: string, options?: ReverseOptions)` は番号を確定できた場合にだけ7桁の文字列を返します。候補や判定の理由が必要なら `resolvePostalCode(input: string, options?: ReverseOptions)` を使います。どちらもサジェストの表示件数にかかわらず、入力の先頭から最も長く一致した地名の全候補を調べます。「晴海」に「晴海町」は含みません。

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

## Types

```ts
type KenAllAddress = {
  source: "ken_all";
  postalCode: string;        // 郵便番号（7桁）
  oldPostalCode: string;     // 旧郵便番号（5桁）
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
  oldPostalCode: string;     // 旧郵便番号（5桁）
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

## Data Source

[日本郵便](https://www.post.japanpost.jp/zipcode/)が無償公開している以下のデータを使用しています。

| ファイル | 内容 |
|---|---|
| utf_ken_all.csv | 標準郵便番号（約12万件） |
| JIGYOSYO.CSV | 事業所個別郵便番号（約2万件） |

サジェストにはデジタル庁の[全国町字マスター](https://dataset.address-br.digital.go.jp/datasets/b80e77a0e2d24e5692be4af885eb3de7/about)を使います。加工した辞書を含むアプリなどを再配布する際は、出典と利用条件の表示を維持してください。

データはビルド時に deflate 圧縮し、ESM と CommonJS で共有する辞書として `dist/data/` に同梱します。
データの更新はパッケージのバージョンアップで反映されます。

### バイナリ辞書の構成

| ファイル | 内容 | 利用する機能 |
|---|---|---|
| `chunks.bin` | 郵便番号の上3桁ごとのデータ、自治体名と頻出する町域名の辞書 | 順引き |
| `kana.bin` | 都道府県名・市区町村名・町域名・事業所名の読み仮名 | 通常版の順引き |
| `offices.bin` | 事業所名の長さごとにまとめた名称と所在地 | 順引き・逆引き |
| `address.bin` | 全国の住所と検索索引 | サジェスト・逆引き |
| `reverse.bin` | 都道府県別の郵便番号・条件と補助住所索引 | 逆引き |

順引きでは、事業所の番号に一致したときだけ該当する事業所名のグループを展開します。逆引きでは、全国・補助の住所をIDで参照します。各ファイルは同じビルドで生成した組み合わせで使用してください。

### バイナリ辞書の読み込み

Node.js では各機能を初めて使うときに対応する `.bin` を同期的に読み込みます。サーバー用にバンドルする場合は `yubin` とそのサブパスを外部依存として扱い、パッケージごと配置してください。

ブラウザではバンドラーが辞書を JavaScript に埋め込みます。実行時に辞書の URL へ通信する必要はありません。バイナリのインポート（`with { type: "bytes" }`）か、Vite の `?url&inline` に対応するバンドラーが必要です。バンドル時に Base64 へ変換される場合があるため、インストール容量の削減率とブラウザの転送量の削減率は異なります。

出典とデータごとの利用条件は [DATA-LICENSES.md](./DATA-LICENSES.md) に記載しています。

### 全国町字マスターの更新

通常のビルドでは、Git に保存した `snapshots/towns.jsonl.br` を使います。海外の GitHub Actions から公式 ZIP を取得すると地域制限で失敗するため、町字データの更新を日本郵便の日次更新から分けています。

`pnpm check:towns` はデジタル庁の[公開カタログ](https://dataset.address-br.digital.go.jp/api/feed/dcat-us/1.1.json)の説明欄にある最終更新日と、保存した ZIP の `Last-Modified` を比較します。GitHub Actions でも毎日 9:53 JST に確認し、新しい版ごとに一度だけ Issue を作成します。配布 URL や日付を特定できない場合はチェックが失敗します。

更新時は、公式 ZIP を取得できる国内の環境で依存関係をインストールし、次のコマンドを実行します。

```bash
pnpm update:towns
pnpm download:data
pnpm build:data
pnpm test
git diff -- snapshots/towns.json
```

`update:towns` は公式 ZIP を検証し、廃止行を除き、都道府県・郡・市区町村・区・町名・逆引き用の小字・京都の通り名をこの順に配列にします。重複を初出順にまとめ、1行1配列の JSON を Brotli で圧縮します。元の ZIP と CSV は保存対象にしません。

`snapshots/towns.json` に取得 URL、配布元の更新日時、ZIP・CSV・圧縮データの SHA-256、CSV の行数と圧縮前のレコード数を記録します。更新時はこのファイルと `towns.jsonl.br` を一緒に PR に含めてください。同じ版が配布されている間は再生成して `git diff --exit-code -- snapshots/` で照合できます。公式 ZIP の差し替え後は元ファイルを保管していないため、過去の版を公式サイトから再取得できるとは限りません。

### 開発用の住所データ

町字IDと郵便番号の対応を検証する中間データの生成には、日本郵便の2ファイルとデジタル庁の全国町字マスター、町字・郵便番号変換表を使います。依存関係をインストールしてから次の順で実行してください。

```bash
pnpm download:address
pnpm build:address
```

生成先は `raw/addresses.jsonl` です。各行の `source` で内容を区別します。

| source | 内容 |
|---|---|
| `ken_all` / `jigyosyo` | 同じ番号の別町域や事業所も残した日本郵便の全行 |
| `town` | 自治体コードと町字IDで照合した有効な町字。京都の通り名は `kyotoStreet` に分離 |
| `unmatched` | 町字IDが空、同じ自治体の標準番号がない、または有効な町字が見つからない対応情報 |
| `manifest` | 最終行に各種別の件数と入力CSV 4件のSHA-256を記録 |

`town.postalCodes` は候補の配列です。空の場合は未対応を表し、複数の場合は丁目・番地などの条件を確認する必要があります。
この中間データは npm パッケージや日次公開の対象に含めていません。

町字マスターの取得先は2026年12月時点の形式です。[デジタル庁のシステム更改](https://www.digital.go.jp/policies/base_registry_address/csv-format-change)後は旧形式の更新が止まるため、継続して最新版を使うには取得先と列定義の見直しが必要です。

中間データと日本郵便の標準・事業所CSVから辞書を作る場合は、続けて `pnpm build:address-index` を実行します。`src/__generated__/` に `chunks.bin`、`kana.bin`、`address.bin`、`reverse.bin`、`offices.bin` と読み込み用のモジュールが生成されます。

### 順引き・サジェスト・逆引き用データの取得と検証

```bash
pnpm install --frozen-lockfile
pnpm download:data
pnpm build:data
pnpm typecheck && pnpm test && pnpm build
```

`download:data` は日本郵便の2ファイルを取得し、HTTP応答、ZIP、文字コード、CSVの形式と最低件数を検証します。
`build:data` は、町字の圧縮データの SHA-256 とレコード数を検証し、順引き・サジェスト・逆引きの辞書を生成し、日本郵便の2ファイルのSHA-256と収録件数を `postal-data.json` に記録します。
このファイルはnpmパッケージにも同梱されるため、収録データを確認できます。

辞書生成時は、従来のDEFLATEとZopfli（5反復）の出力を比較し、小さい方を採用します。全国住所・補助住所のZIPは内部のファイルごとに比較し、再構築後のZIP全体が大きくなる場合も元の形式を保持します。各辞書の展開結果が再圧縮前と一致することをビルド時に検証します。

Zopfliは開発依存のWebAssembly版を使い、最大8ワーカーで実行します。利用側のアプリでは従来どおり `fflate` で展開できます。

日次更新は `.github/workflows/release.yml` に集約しています。毎日9:23 JSTに以下を実行します。

1. 日本郵便の2ファイルを取得し、Git に保存した町字データと合わせて検証します。
2. npmの最新公開版に同梱された `postal-data.json` と比較します。旧版にこのファイルがない場合は、初回更新として扱います。
3. データに変更があればパッチ版を選び、lint・型チェック・テスト・ビルドを実行します。
4. 検証後にバージョンと取得記録をmainへコミットし、npmに公開してGitHub Releaseを作成します。

全国町字マスターだけの変更は公開判定に含めず、次のパッケージ公開時に反映します。npm公開が失敗しても、次回は実際の公開版と比較するため再試行できます。
npmの公開要求が成功した後も、公開前のスキャンで取得可能になるまで時間がかかります。
このワークフローは、公開要求が成功した実行に限り30秒間隔で最大30分待機します。
期限内に取得できなければ、サマリーに「受付済み・取得未確認」と記録して停止します。
その際は、対象バージョンがnpmで取得可能になったことを確認してからワークフローを再実行してください。
GitHub Releaseの作成だけが失敗したときは、次版を公開する前に作成を再試行します。
タグの対象にはnpmが記録した公開元コミットを使用するため、その後mainが進んでも公開元を保持できます。
取得やnpmの照会に失敗した場合は、その実行を失敗にして公開を止めます。
取得から公開まで同じCSVを使用します。

GitHubの非活動による定期実行停止を防ぐため、変更のない月も取得記録をmainへ月1回コミットします。
このため、Actionsの `contents: write` とmainへの書き込み許可が必要です。
ブランチ保護で書き込みを制限する場合は、運用に合わせて更新方法を変更してください。

npmのTrusted Publisherは、既存の `release.yml` を使用します。
Actionsの `Release and update postal data` から手動実行することもできます。
`v*` タグによる手動リリースも引き続き使えます。タグ名と `package.json` のバージョンを一致させてください。
mainの `package.json` を公開済みの版より大きいバージョンに更新したときも、次回の定期実行で公開します。
データ変更だけを公開する運用では、npmの `latest` を最新の正式版に保ってください。
実行の成否に加えて、サマリーの公開バージョンと取得データのハッシュを確認できます。

## License

MIT
