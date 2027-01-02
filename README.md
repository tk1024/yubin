<h1 align="center"><img src="./playground/logo.svg" alt="" width="48" height="48"><br>yubin</h1>

<p align="center">日本の郵便番号と住所を相互に検索し、入力途中の住所から候補を取得できます。</p>

**日本語** · [English](./README.en.md) &nbsp; · &nbsp; [ドキュメント](https://tk1024.github.io/yubin/docs/) · [Playground](https://tk1024.github.io/yubin/) · [npm](https://www.npmjs.com/package/yubin)

<!-- docs:features -->
## 特徴

- **TypeScriptネイティブ** — 型推論とコード補完による型安全な開発
- **オフライン動作** — 外部通信・APIキー不要
- **軽量な圧縮辞書** — バイナリ圧縮と辞書の共有によるサイズ削減
- **モジュール構成** — 必要な機能だけをインポート可能
- **同期API** — Node.js・ブラウザの両方に対応
- **非同期API** — ブラウザの Web Worker で辞書を展開・検索
- **日本特有の住所表記** — 京都の通り名、北海道の条・線、ビルの階別番号に対応
- **曖昧な住所の検索** — 郵便番号の候補と判定理由を取得可能

<!-- docs:start -->
## はじめに

`yubin` をインストールして、必要な関数を読み込みます。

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

ブラウザで住所の候補を非同期に取得するには、`yubin/async/suggest` を使います。

```ts
import { suggest } from "yubin/async/suggest";

const { items } = await suggest("中央区", { limit: 5 });
```

<!-- docs:demo -->
<details open>
<summary>郵便番号から住所を検索（150-0001）</summary>

[![郵便番号から住所を検索（150-0001）](./docs/postal.gif)](https://tk1024.github.io/yubin/#postal)

</details>

<details>
<summary>住所から郵便番号を逆引き（大阪市北区梅田）</summary>

[![住所から郵便番号を逆引き（大阪市北区梅田）](./docs/reverse.gif)](https://tk1024.github.io/yubin/#reverse)

</details>

<details>
<summary>住所候補を絞り込む（中央区 → 中央区日本橋本）</summary>

[![住所候補を絞り込む（中央区 → 中央区日本橋本）](./docs/suggest.gif)](https://tk1024.github.io/yubin/#suggest)

</details>

<!-- docs:sizes -->
## バンドルサイズ

| 同期版のモジュール | 圧縮前 | gzip |
|---|---:|---:|
| `yubin` | 1,188 KB | 881 KB |
| `yubin/lite` | 1,048 KB | 776 KB |
| `yubin/normalize` | 504 B | 362 B |
| `yubin/suggest` | 536 KB | 391 KB |
| `yubin/reverse` | 1,347 KB | 1,000 KB |
| 同期版の全モジュール | 2,097 KB | 1,563 KB |

ブラウザ向けのサイズの目安です。同期版のモジュールをまとめると、共通の辞書は一度だけ含まれます。
サジェストの非同期版は gzip で呼び出し側が約 0.7 KB、初回に読み込む Worker と辞書を含めて約 392 KB です。

<!-- docs:links -->
[APIリファレンス](./docs/api.md) · [開発者向けガイド](./docs/development.md)

## ライセンス

コードは[MIT](./LICENSE)。日本郵便とデジタル庁のデータを使用しています。再配布時は[データの出典と利用条件](./DATA-LICENSES.md)をご確認ください。
