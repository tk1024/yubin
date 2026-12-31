# How it works

<!-- docs:narrow -->

## Narrowing down an address

A search for 日本橋 returns three matches. Adding 中央区 leaves two, one in Tokyo and one in Osaka. Entering 東京都中央区日本橋 narrows the result to a single postal code, `1030027`.

<!-- comparison -->

[getPostalCode](https://tk1024.github.io/yubin/docs/en/#reverse) returns a seven-digit string only when it can determine a single postal code. If it returns `null`, use [resolvePostalCode](https://tk1024.github.io/yubin/docs/en/#resolve) to see the matching addresses and why the lookup could not settle on a code.

<!-- docs:conditions -->

## Lot numbers and recipients

Postal codes can vary by lot number within the same town. In 牧之原, Shimada, Shizuoka, the postal code for lots 250–343 excludes several lots, including 255.

```ts
import { getPostalCode } from "yubin/reverse";

getPostalCode("島田市牧之原254番地"); // "4280049"
getPostalCode("島田市牧之原255番地"); // "4270108"
getPostalCode("島田市牧之原255");     // null
```

In the last example, yubin cannot tell whether 255 is a lot number. If your form autofills postal codes, ask the user to include 番地 before filling in the field.

Some organizations have a dedicated postal code. To find it, yubin matches both the registered address and the recipient. The postal code for 札幌市中央区北1条西2丁目 is `0600001`. [Specifying 札幌市役所 as the recipient](https://tk1024.github.io/yubin/docs/en/#offices) gives `0608611`.

<!-- docs:postal -->

## Finding an address by postal code

[getAddress](https://tk1024.github.io/yubin/docs/en/#postal) removes the postal mark and hyphen from 〒１５０－０００１ and converts the full-width digits to ASCII. It looks up `1500001` in the dictionary and returns 東京都 as the prefecture, 渋谷区 as the city, and 神宮前 as the town.

If the input cannot be normalized to seven digits or the code is missing from the dictionary, the function returns `null`.

<!-- docs:suggest -->

## Completing a partial address

For 日本橋, [suggest](https://tk1024.github.io/yubin/docs/en/#suggest) lists addresses where the town name matches 日本橋 exactly, followed by towns that start with 日本橋, such as 日本橋茅場町 and 日本橋人形町.

A reverse lookup for 日本橋 excludes 日本橋茅場町. Once a user picks a suggestion, pass the full address, including the prefecture, to the reverse lookup to distinguish places with the same name.

<!-- docs:dictionary -->

## When dictionaries load

yubin includes compressed dictionaries. Once the app has loaded them, searches work offline and keep the address on the device.

Synchronous suggestions and reverse lookups share a nationwide address index that yubin decompresses on first use. For reverse lookups, yubin retrieves postal codes and rules for the prefectures with matching addresses and reuses them in later searches.
