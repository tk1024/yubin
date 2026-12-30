# yubin の開発と運用

[README](../README.md) · [English](./development.en.md)

## CI と同じ環境で検証する

Node.js は `.nvmrc`、pnpm は `package.json` の `packageManager` で指定した版を使います。以下は nvm と Corepack を使う例です。[actionlint](https://github.com/rhysd/actionlint/releases) は、`.github/workflows/ci.yml` の `ACTIONLINT_VERSION` で指定した版を事前にインストールしてください。

新しい依存バージョンを選ぶときは、直接依存・間接依存ともに npm での公開から72時間待ちます。待機時間は `pnpm-workspace.yaml` の `minimumReleaseAge` で分単位で指定します。既存のロックファイルを使う `--frozen-lockfile` は公開日時を再確認しません。

```sh
nvm install
corepack enable pnpm
pnpm install --frozen-lockfile
actionlint
pnpm lint
pnpm download:data
pnpm build:data
pnpm typecheck
pnpm test
pnpm --dir playground exec playwright install --only-shell chromium
pnpm test:playground
pnpm check:package
pnpm exec knip
```

Knip は配布用の辞書への参照も調べるため、ビルドを含む `pnpm test:playground` の後に実行します。公開 API、Playground、ベンチマークの入口は `knip.json` に記載しています。

## ライブラリのビルド

辞書生成やビルドのコマンドは、実行時に `pnpm build:scripts` で開発用スクリプトを `raw/tools/` にコンパイルします。スクリプトはリポジトリのルートから実行してください。

`pnpm build` は `tsconfig.build.json` の設定に従って `build.config.ts` を実行します。このスクリプトは TypeScript 7.1 の同期 API（`typescript/sync`）で型宣言を生成し、esbuild で同期版の5エントリを ESM と CommonJS に変換します。モジュールをファイルごとに出力するため、`yubin` と `yubin/lite` は住所辞書のキャッシュを共有できます。

ブラウザ向けの非同期版は `yubin/async`、`yubin/async/lite`、`yubin/async/suggest`、`yubin/async/reverse` の4エントリで、ESM 専用です。バンドラーが各 Worker を検出できるように、`new Worker(new URL(..., import.meta.url), { type: "module" })` の相対パスは文字列リテラルで指定してください。`pnpm build` では各 Worker の参照先とバンドルに含まれる辞書を照合し、`dist/async/` に CommonJS のコードや型宣言がないことも確認します。

`src/` 内の TypeScript ファイルは拡張子なしの相対パスで参照してください。ビルド時に JS と型宣言の参照先を形式ごとに書き換えます。`__generated__/*.cjs` は `#dict/*` に変換し、両形式で同じ辞書を使います。

## バンドルサイズの測定

`pnpm build` の後に `pnpm size:browser` を実行します。各エントリの公開 API を残してブラウザ向けコードを esbuild で最小化し、gzip レベル6で圧縮したサイズも測定します（1 KB = 1,000 B）。

`all` は同期版の5エントリをまとめたサイズで、共通の辞書は一度だけ含みます。非同期版ではエントリごとに呼び出し側（`clientGzip`）と辞書を含む Worker（`workerGzip`）を別々に圧縮し、合計を `gzip` に表示します。

### CI での容量と検索時間の比較

`pnpm build:data` と `pnpm build` の後、リポジトリのルートで `node scripts/benchmark/report.mjs` を実行します。CI では同じビルドを使い、各エントリの gzip サイズと検索時間の基準値との差を Actions のジョブサマリーに表示します。正の差はサイズの増加または検索の低速化を表します。計測値の変動だけでは CI は失敗しません。

[計測スクリプト](../scripts/benchmark/postal-db.mjs) は入力ごとに新しい Node.js プロセスを5回起動し、中央値を採用します。初回は ESM の読み込み開始から検索結果の取得まで、反復はウォームアップ後の1回当たりの平均です。順引きは通常番号と事業所番号を各1万回、サジェストは「晴海」、逆引きは「中央区晴海」と事業所指定を各1,000回測ります。これらは事前に500回ずつ実行します。「大」の先頭20件（suggestWide）と「本町」の逆引き（reverseWide）は50回の後に100回測ります。

比較前に Node.js、OS、CPU とデータの識別子（日本郵便の2ファイルと町字スナップショットの SHA-256 の先頭12桁）を照合します。環境や辞書が違う場合は参考値です。基準を更新するときは同じ環境で複数回確認し、採用した CI 実行の比較ステップ末尾の JSON を [baseline.json](../scripts/benchmark/baseline.json) に保存します。ローカル環境の値を採用する場合は `node scripts/benchmark/report.mjs --update` で更新できます。差分と更新理由を PR で確認してください。

## 辞書の構成と更新

yubin は住所や郵便番号の重複を取り除き、[Kotopack](https://github.com/tk1024/kotopack) で5つの辞書をそれぞれ Brotli 11 で圧縮します。`dist/data/` には、ESM と CommonJS で共用するバイナリ辞書と、各形式の JavaScript 復元器を同梱します。利用者が Kotopack をインストールする必要はありません。

### バイナリ辞書の構成

| ファイル | 内容 | 利用する機能 |
|---|---|---|
| `chunks.bin` | 郵便番号の上2桁ごとのデータ、自治体名と頻出する町域名の辞書 | 順引き |
| `kana.bin` | 都道府県名・市区町村名・町域名・事業所名の読み仮名 | 通常版の順引き |
| `offices.bin` | CSV 順に並べた事業所名・所在地・郵便番号・別名 | 順引き・逆引き |
| `address.bin` | 全国の住所と検索索引 | サジェスト・逆引き |
| `reverse.bin` | 都道府県別の郵便番号・条件と補助住所索引 | 逆引き |

各辞書は初回利用時にファイル単位で展開します。順引きでは、郵便番号の上2桁に対応する地域の住所を復元します。通常の住所を調べるときに事業所辞書は開きません。事業所を初めて参照すると全国の事業所データを復元し、番号と社名の索引はそれぞれ必要になった時点で作ります。

サジェストと逆引きでは、住所の階層から検索キーを復元し、入力の先頭文字に対応する候補を初回だけ並べ替えます。逆引きでは、全国・補助の住所を ID で参照します。辞書と復元器は同じビルドで生成した組み合わせで使用してください。

### npm 配布物の検査

`pnpm download:data` で取得した日本郵便の CSV と、デジタル庁の町字マスターから作ったスナップショットを `pnpm build:data` で上記の辞書に変換します。[出典と利用条件](../DATA-LICENSES.md) のほか、CSV の SHA-256 は [postal-data.json](../postal-data.json)、スナップショットの取得記録は [snapshots/towns.json](../snapshots/towns.json) で確認できます。

`pnpm build` の後に `pnpm check:package` を実行します。

- `npm pack` の成果物に含まれるコード・型・辞書を手元のビルドと照合し、取得記録と利用条件の同梱を確認します。同じビルドの既存ファイルは `pnpm check:package ./yubin-x.y.z.tgz` で検査できます。
- publint で全9エントリの公開設定を検査します。Are the Types Wrong?（`attw`）では、同期版の5エントリは ESM と CommonJS の両方で、非同期版の4エントリは `esm-only` プロファイルで型解決を検査します。
- 圧縮辞書を再び巨大な文字列として埋め込む変更を検出するため、JavaScript は1ファイルあたり64 KiBを上限にしています。これは配布形式を保つための基準です。

公開後は [Socket の yubin ページ](https://socket.dev/npm/package/yubin) で新しい版を選び、難読化の警告と対象ファイルを確認します。0.2.5 では圧縮した住所データを Base64 で JS に埋め込んでいました。警告が続く場合は、該当箇所を公開元のソースと照合します。誤検知と判断できた場合に限り、対象の版・ファイル・生成手順を添えて [Socket の窓口](https://docs.socket.dev/docs/socket-firewall-free) に調査を依頼します。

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

### Kotopack の取得と検証

`pnpm build:data` と `pnpm build:address-index` は、[scripts/kotopack.ts](../scripts/kotopack.ts) に固定したコミットのソースを GitHub から初回だけ取得します。`raw/kotopack-<コミットSHA>.zip` に保存し、再利用時も展開前に SHA-256 を検証します。取得したソースは yubin の TypeScript コンパイラでビルドします。Kotopack の npm パッケージや追加のインストール処理は不要です。

更新時は対象コミットの差分を確認し、ZIP の中身をそのコミットと照合してから、コミット SHA と ZIP の SHA-256 を一緒に変更してください。検証に失敗した場合は辞書を更新しません。GitHub が同じコミットの ZIP を再生成した場合も、中身を照合してからハッシュを更新します。

ビルド中に住所・読み仮名・候補順を元データと照合します。最後に各辞書を配布用ローダーで開き、展開結果が圧縮前のバイト列と一致してから、5辞書と復元器をまとめて切り替えます。

### 日次更新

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

公開する場合は、データ更新のコミットがあればその後に、現在のコミットIDを `gitHead` に記録します。
ビルド済みのファイルを一度だけ梱包し、`pnpm check:package` で検査した同じアーカイブをnpmに公開します。
ローカルのディレクトリから公開する場合は、引き続き `prepublishOnly` を実行します。

### 辞書生成を中断した後の復旧

`pnpm build:data` と `pnpm build:address-index` は、辞書と取得記録を `raw/.dictionary-build/` に生成してから切り替えます。強制終了や復元の失敗でこのディレクトリが残ると、次のビルドは退避ファイルを保護するために停止します。

1. 同じ作業ディレクトリで辞書生成が動いていないことを確認し、`raw/.dictionary-build/` を別の名前に変更して保管します。
2. 保管先に `next/` があれば、切り替えは未完了です。`previous/` があれば `src/__generated__/` に、`previous.json` があればリポジトリ直下の `postal-data.json` に戻します。復元先にファイルやディレクトリがあれば、先に別の場所に移してください。`next/` がなければ退避ファイルは戻しません。切り替え後の後片付けで一部が削除されている可能性があります。
3. 元の生成コマンドを再実行し、成功を確認してから辞書を使い、保管先を削除します。

## Playground の開発

Playground は非公開の pnpm ワークスペースです。通常の CI ではルートと Playground の両方をテストします。npm 公開用のジョブでは `pnpm --filter yubin install --frozen-lockfile` でルートの依存だけをインストールし、Playground のテストを除外します。

ローカルで試す場合は、リポジトリのルートで以下を実行してください。

```sh
pnpm install --frozen-lockfile
pnpm download:data
pnpm build:data
pnpm build
pnpm playground
```

サイトだけを変更する場合、2回目からは `pnpm playground` で起動できます。ライブラリの変更は `pnpm build` で反映します。

ブラウザテストは、初回に `pnpm --dir playground exec playwright install --only-shell chromium` で Chromium を用意してから `pnpm test:playground` を実行します。CI ではビルド済みのサイトをそのまま検証します。

`pnpm build:playground` は GitHub Pages 用の静的サイトを `playground/dist/` に生成します。CI（`.github/workflows/ci.yml`）では、`test` ジョブで辞書を一度だけ生成し、同じ辞書で型チェック、テスト、ライブラリとサイトのビルドを実行します。

Pages の配信元に GitHub Actions を設定すると、`main` へのプッシュ時に `lint` と `test` の両方が成功した場合だけ、その実行でビルドしたサイトを配信します。手動で再配信するには GitHub Actions の「CI」から「Run workflow」で `main` を選びます。PR では配信しません。

### 取得データの更新が中断した場合

更新中に使うディレクトリは日本郵便が `raw/.postal-update/`、アドレス・ベース・レジストリが `raw/.abr-update/`、町字スナップショットが `snapshots/.towns-update/` です。
更新処理が動いていないことを確認し、残ったディレクトリを別名で保管してください。`.previous` は更新前のファイルです。退避前のファイルが親ディレクトリに残ることもあります。新旧のファイルを混ぜず、更新前の一式を復元するか、同じ入力から一式を再生成してから辞書をビルドしてください。

退避ファイルが一部しかない場合は、部分的に戻さず、一式を再取得または再生成してください。

## 依存バージョンの確認

CI の `dependencies` ジョブは、pnpm のロックファイルにある直接・間接依存をバージョン別に数えます。OS 別のパッケージも含み、バージョン更新は旧版の削除と新版の追加として集計します。

PR ではマージ先とマージ結果、main への push では更新前後を比較します。手動実行では同じコミットを比較するため、公開日時の再検査は行いません。

新たに加わるバージョンは、インストール前に npm の公開日時を確認します。公開から72時間未満ならログに表示される UTC の時刻以降に CI を再実行してください。公開日時を取得できないときも検査は停止します。npm の応答とパッケージ名・バージョンを確認してください。
