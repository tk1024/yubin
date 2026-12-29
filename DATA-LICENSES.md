# データの出典と利用条件

yubin のソースコードには [MIT ライセンス](./LICENSE) が適用されます。住所・郵便番号データには、提供元ごとの利用条件が適用されます。

## npm パッケージに同梱する辞書

yubin プロジェクトは、日本郵便株式会社の[郵便番号データ](https://www.post.japanpost.jp/service/search/zipcode/download/utf-readme.html)と[大口事業所個別番号データ](https://www.post.japanpost.jp/service/search/zipcode/download/office/readme.html)を郵便番号ごとに集約・圧縮して、順引き用の辞書を作成しています。

逆引き用には、日本郵便の標準郵便番号データから町域ごとの郵便番号と適用条件を抽出し、都道府県別に圧縮しました。下記の全国町字マスターから作成した住所辞書と照合し、日本郵便の町域表記を補う索引も作成しました。京都市の通り名や北海道の条・線、町域に属する小字などを照合し、逆引き用の別表記を追加しました。

逆引き用の事業所辞書は、日本郵便の大口事業所個別番号データから正式名称、住所、郵便番号を抽出し、事業所名の長さごとに圧縮しました。

日本郵便株式会社は、この 2 種類のデータについて著作権を主張せず、自由な配布を認めています。

### 住所サジェスト・逆引き用の全国辞書

出典はデジタル庁の[全国 町字マスター](https://dataset.address-br.digital.go.jp/datasets/b80e77a0e2d24e5692be4af885eb3de7/about)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)、[ABR 利用規約](https://www.digital.go.jp/policies/base_registry_address_tos)）です。yubin プロジェクトが廃止行を除き、都道府県から町名までの住所を抽出・集約して、検索キーを正規化し、圧縮しました。

リポジトリの `snapshots/towns.jsonl.br` も同じ全国町字マスターを yubin プロジェクトが加工したものです。住所の階層と逆引きに使う小字・通り名を抽出し、重複を除いて圧縮しています。配布元と対象版は `snapshots/towns.json` に記録しています。

辞書を含むアプリなどを再配布する際は、提供元と出典、ライセンスへのリンク、加工内容を記載してください。さらに変更を加えた場合は、その旨も明記してください。

## 開発用の住所データ

逆引きの開発では、全国町字マスターと日本郵便のデータを次の変換表と照合します。変換表と照合後の中間データは npm パッケージには含めていません。

- [ABR町字・郵便番号変換表](https://dataset.address-br.digital.go.jp/datasets/1098a4f61dab4f52997839d04245132a/about)（デジタル庁）には [ABR 利用規約](https://www.digital.go.jp/policies/base_registry_address_tos) が適用されます。個別の指定がない部分は[公共データ利用規約（第 1.0 版）](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0)に従い、出典を記載し、加工した場合はその旨と加工者を明記してください。郵便番号には上記の日本郵便の利用条件が適用されます。
