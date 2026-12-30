import { useLayoutEffect, useRef } from "react";
import type { Address } from "yubin";
import type { LiteAddress } from "yubin/lite";
import { normalizePostalCode } from "yubin/normalize";
import type { PostalCodeResult } from "yubin/reverse";
import { highlightCode } from "./highlight";
import type { Mode, SearchResult } from "./search";

type Actions = {
  disabled: boolean;
  select: (mode: Mode, input: string) => void;
  goToPage: (offset: number) => void;
  copy: (text: string) => void;
};

export function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true">
      <use href={`#${name}`} />
    </svg>
  );
}

function Code({ id, text }: { id: string; text: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    highlightCode(node, text);
    node.parentElement?.scrollTo(0, 0);
  }, [text]);
  return <code id={id} ref={ref} />;
}

export function Editor({
  code,
  json,
  copy,
  disabled,
}: {
  code: string;
  json: string;
} & Pick<Actions, "copy" | "disabled">) {
  return (
    <section className="panel editor" aria-label="サンプルコードと実行結果">
      <div className="row bar">
        <h2>
          <Icon name="code" />
          サンプルコード
        </h2>
        <button
          type="button"
          data-copy="snippet"
          disabled={disabled}
          onClick={() => copy(code)}
        >
          <Icon name="copy" />
          コピー
        </button>
      </div>
      <pre>
        <Code id="snippet" text={code} />
      </pre>
      <div className="row bar">
        <h2>
          <span className="braces">{"{ }"}</span>実行結果{" "}
          <span className="tag">JSON</span>
        </h2>
        <button
          type="button"
          data-copy="json"
          disabled={disabled || !json}
          onClick={() => copy(json)}
        >
          <Icon name="copy" />
          コピー
        </button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: キーボードだけでも長い JSON をスクロールできるようにする。 */}
      <pre id="response" tabIndex={0}>
        <Code id="json" text={json} />
      </pre>
    </section>
  );
}

type SummaryProps = {
  symbol: string;
  title: string;
  reading: string;
  copyText?: string;
} & Pick<Actions, "copy" | "disabled">;
function Summary({
  symbol,
  title,
  reading,
  copyText = title,
  disabled,
  copy,
}: SummaryProps) {
  return (
    <div className="summary">
      <span className="marker">
        <Icon name={symbol} />
      </span>
      <div>
        <strong>{title}</strong>
        {reading && <p>{reading}</p>}
      </div>
      <button
        type="button"
        aria-label="検索結果をコピー"
        disabled={disabled}
        onClick={() => copy(copyText)}
      >
        <Icon name="copy" />
      </button>
    </div>
  );
}

function Forward({
  value,
  input,
  copy,
  disabled,
}: { value: Address | LiteAddress | null; input: string } & Actions) {
  if (!value)
    return (
      <p className="hint">
        {normalizePostalCode(input)
          ? "該当する住所が見つかりません。"
          : "郵便番号は7桁の数字で入力してください。"}
      </p>
    );
  const office = value.source === "jigyosyo";
  const address =
    value.prefecture +
    value.city +
    value.town +
    (office ? value.streetAddress : "");
  const reading =
    "prefectureKana" in value
      ? [value.prefectureKana, value.cityKana, value.townKana].join(" ")
      : "";
  const rows = [
    ["都道府県", value.prefecture],
    ["市区町村", value.city],
    ["町域", value.town],
    ...(office
      ? [
          ["番地など", value.streetAddress],
          ["事業所名", value.companyName],
          ["取扱郵便局", value.postOffice],
        ]
      : []),
    ["市区町村コード", value.jisCode],
    ["データ種別", office ? "事業所個別郵便番号" : "一般郵便番号"],
  ];
  return (
    <>
      <Summary
        symbol="pin"
        title={address}
        reading={reading}
        copy={copy}
        disabled={disabled}
      />
      <dl>
        {rows.map(([key, val]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{val || "—"}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const postal = (s: string) => `${s.slice(0, 3)}-${s.slice(3)}`;
function Reverse({
  result,
  select,
  disabled,
  copy,
}: { result: PostalCodeResult } & Actions) {
  if (result.status === "notFound")
    return (
      <p className="hint">
        町域まで入力するか、住所サジェストで候補を探してください。
      </p>
    );
  if (result.status === "unique") {
    const first = result.candidates[0];
    const number = postal(result.postalCode);
    return (
      <>
        <Summary
          symbol="mail"
          title={`〒${number}`}
          reading={first.address}
          copyText={number}
          copy={copy}
          disabled={disabled}
        />
        {first.source === "jigyosyo" && (
          <p className="hint">{first.companyName}</p>
        )}
        {first.condition && <p className="hint">適用条件　{first.condition}</p>}
      </>
    );
  }
  return (
    <>
      <p className="hint">
        {result.status === "unresolved"
          ? "郵便番号を確定できません。住所や番地、建物名をご確認ください。"
          : "複数の郵便番号が該当します。候補を選ぶと住所を確認できます。"}
      </p>
      <div className="choices">
        {result.candidates.map((c, index) => (
          <button
            type="button"
            // biome-ignore lint/suspicious/noArrayIndexKey: 同一内容の候補もあり、検索ごとに一覧全体を置き換える。
            key={index}
            className="choice"
            disabled={disabled}
            onClick={() => select("postal", postal(c.postalCode))}
          >
            <span>
              {c.address}
              {(c.condition || c.source === "jigyosyo") && (
                <small>
                  {c.source === "jigyosyo" ? c.companyName : c.condition}
                </small>
              )}
            </span>
            <span>〒{postal(c.postalCode)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Suggestions({
  result,
  select,
  goToPage,
  disabled,
}: { result: Extract<SearchResult, { mode: "suggest" }> } & Actions) {
  const {
    page: { offset, limit },
    value: { items, hasMore },
  } = result;
  if (!items.length)
    return (
      <p className="hint">
        候補が見つかりません。市区町村名や町域名の先頭から入力してください。
      </p>
    );
  return (
    <>
      <p className="hint">候補を選ぶと郵便番号を検索できます。</p>
      <div className="choices">
        {items.map((item) => (
          <button
            type="button"
            className="choice"
            key={item.address}
            disabled={disabled}
            onClick={() => select("reverse", item.address)}
          >
            <span>{item.address}</span>
            <span>{item.match === "exact" ? "完全一致" : "前方一致"}</span>
          </button>
        ))}
      </div>
      {(offset > 0 || hasMore) && (
        <div className="page">
          <button
            type="button"
            disabled={disabled || !offset}
            onClick={() => goToPage(offset - limit)}
          >
            前へ
          </button>
          <span>
            {offset + 1}〜{offset + items.length}件目
          </span>
          <button
            type="button"
            disabled={disabled || !hasMore}
            onClick={() => goToPage(offset + limit)}
          >
            次へ
          </button>
        </div>
      )}
    </>
  );
}

export function Results({
  result,
  ...actions
}: { result: SearchResult } & Actions) {
  switch (result.mode) {
    case "postal":
      return <Forward value={result.value} input={result.input} {...actions} />;
    case "reverse":
      return <Reverse result={result.value} {...actions} />;
    case "suggest":
      return <Suggestions result={result} {...actions} />;
  }
}
