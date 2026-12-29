# yubin

Japanese postal code to address lookup. Offline, sync API. Node.js / browser.

- 標準郵便番号（ken_all）と事業所個別郵便番号（JIGYOSYO）の両方に対応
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

データはビルド時に deflate 圧縮してパッケージに同梱されます。
データの更新はパッケージのバージョンアップで反映されます。

出典とデータごとの利用条件は [DATA-LICENSES.md](./DATA-LICENSES.md) に記載しています。

### 開発用の住所データ

サジェストと逆引きの開発には、日本郵便の2ファイルとデジタル庁の全国町字マスター、町字・郵便番号変換表を使います。依存関係をインストールしてから次の順で実行してください。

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

### 開発用の住所検索辞書

`pnpm build:address` の後に `pnpm build:address-index` を実行すると、町字の件数を確認し、`src/__generated__/address.bin` を生成します。辞書には町名までの住所と検索キーを収録し、丁目や郵便番号の条件は元の中間データに残します。辞書と検索機能はまだ npm パッケージに含めていません。

リポジトリ直下で次のコマンドを実行すると、生成した辞書を使って検索できます。

```bash
pnpm exec tsx -e 'import { readFileSync } from "node:fs"; import { createAddressSearch } from "./src/address/search"; const search = createAddressSearch(readFileSync("src/__generated__/address.bin")); console.log(search("中央区晴"))'
```

都道府県・郡・市区町村・政令市の区・町名の先頭から検索します。「中央区」では区までを返し、「中央区晴」と続けると「東京都中央区晴海」が候補になります。完全一致を優先し、同順位では元データの登録順に表示します。既定は先頭20件で、`search("中央区", { limit: 1, offset: 0 })` のように取得範囲を指定できます。`hasMore` は続きの有無を表します。

### 順引きデータの取得と検証

```bash
pnpm install --frozen-lockfile
pnpm download:data
pnpm build:data
pnpm typecheck && pnpm test && pnpm build
```

`download:data` は両CSVのHTTP応答、ZIP、文字コード、列数、最低件数を検証します。
`build:data` は、元CSVのSHA-256と収録件数を `postal-data.json` に記録します。
このファイルはnpmパッケージにも同梱されるため、収録データを確認できます。

日次更新は `.github/workflows/release.yml` に集約しています。毎日9:23 JSTに以下を実行します。

1. 日本郵便から両CSVを取得し、データを検証します。
2. npmの最新公開版に同梱された `postal-data.json` と比較します。旧版にこのファイルがない場合は、初回更新として扱います。
3. データに変更があればパッチ版を選び、lint・型チェック・テスト・ビルドを実行します。
4. 検証後にバージョンと取得記録をmainへコミットし、npmに公開してGitHub Releaseを作成します。

同じデータでは再公開しません。npm公開が失敗しても、次回は実際の公開版と比較するため再試行できます。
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
