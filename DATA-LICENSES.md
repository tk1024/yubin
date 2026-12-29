# データの出典と利用条件

yubin のソースコードには [MIT ライセンス](./LICENSE) が適用されます。住所・郵便番号データには、提供元ごとの利用条件が適用されます。

## npm パッケージに同梱する辞書

yubin プロジェクトは、日本郵便株式会社の[郵便番号データ](https://www.post.japanpost.jp/service/search/zipcode/download/utf-readme.html)と[大口事業所個別番号データ](https://www.post.japanpost.jp/service/search/zipcode/download/office/readme.html)を郵便番号ごとに集約・圧縮して、順引き用の辞書を作成しています。

日本郵便株式会社は、この 2 種類のデータについて著作権を主張せず、自由な配布を認めています。

## 開発用の住所データ

yubin プロジェクトは、デジタル庁のアドレス・ベース・レジストリ（ABR）から次のデータを抽出し、日本郵便のデータと照合・統合して、住所検索用の中間データを作成します。ABR のデータとこの中間データは npm パッケージには含めていません。

- [全国 町字マスター](https://dataset.address-br.digital.go.jp/datasets/b80e77a0e2d24e5692be4af885eb3de7/about)（デジタル庁）には [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) が適用されます。再配布時は提供元と出典、ライセンスへのリンクを記載し、変更した場合はその旨を明記してください。
- [ABR町字・郵便番号変換表](https://dataset.address-br.digital.go.jp/datasets/1098a4f61dab4f52997839d04245132a/about)（デジタル庁）には [ABR 利用規約](https://www.digital.go.jp/policies/base_registry_address_tos) が適用されます。個別の指定がない部分は[公共データ利用規約（第 1.0 版）](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0)に従い、出典を記載し、加工した場合はその旨と加工者を明記してください。郵便番号には上記の日本郵便の利用条件が適用されます。
