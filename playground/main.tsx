import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Editor, Icon, Results } from "./render";
import {
  loadLookup,
  type Mode,
  planSearch,
  type Search,
  type SearchResult,
  snippet,
} from "./search";

const modes = {
  postal: {
    title: "郵便番号から住所",
    icon: "mail",
    label: "郵便番号",
    examples: ["150-0001", "100-0001", "060-8611"],
  },
  reverse: {
    title: "住所から郵便番号",
    icon: "pin",
    label: "住所",
    examples: ["大阪市北区梅田", "日本橋", "仙台市青葉区中央アエル2F"],
  },
  suggest: {
    title: "住所サジェスト",
    icon: "list",
    label: "住所の一部",
    examples: ["中央区", "博多", "東"],
  },
};

function example() {
  const hash = location.hash.slice(1);
  const mode: Mode = hash === "reverse" || hash === "suggest" ? hash : "postal";
  return { mode, lite: hash === "lite" };
}

type Form = {
  mode: Mode;
  lite: boolean;
  offset: number;
  inputs: Record<Mode, string>;
  phase: "composing" | "typing" | "submitted";
};

function initialForm(): Form {
  return {
    ...example(),
    offset: 0,
    phase: "submitted",
    inputs: {
      postal: modes.postal.examples[0],
      reverse: modes.reverse.examples[0],
      suggest: modes.suggest.examples[0],
    },
  };
}

type View = {
  form: Form;
  search: Search;
  result?: SearchResult;
  error?: boolean;
};

function plan(form: Form) {
  return planSearch(form.mode, form.inputs[form.mode], form.lite, form.offset);
}

function useSearch(form: Form) {
  const [view, setView] = useState<View>(() => ({ form, search: plan(form) }));
  useLayoutEffect(() => {
    if (form.phase === "composing") return;
    let cancelled = false;
    async function run() {
      const search = plan(form);
      if (!search.input.trim()) {
        setView({ form, search });
        return;
      }
      if (search.mode !== "postal") setView({ form, search });
      try {
        const lookup = await loadLookup(search);
        if (!cancelled) setView({ form, search, result: lookup() });
      } catch {
        if (!cancelled) setView({ form, search, error: true });
      }
    }
    let timer: number | undefined;
    if (form.phase === "typing") timer = window.setTimeout(run, 140);
    else run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form]);
  // 再検索を待つ間やIME変換中は、前の結果を表示したままボタン操作だけを止める。
  return { ...view, disabled: view.form !== form };
}

function Playground() {
  const [form, setForm] = useState(initialForm);
  const { mode, inputs, lite } = form;
  const { label, examples } = modes[mode];
  const input = inputs[mode];
  const query = useRef<HTMLInputElement>(null);
  const { search, result, error, disabled } = useSearch(form);
  const json = useMemo(
    () => (result ? JSON.stringify(result.value, null, 2) : ""),
    [result],
  );
  const [notice, setNotice] = useState("");
  const hideNotice = useRef<number>(undefined);

  useEffect(() => {
    function openExample() {
      const next = example();
      setForm((current) => ({
        ...current,
        ...next,
        offset: 0,
        phase: "submitted",
      }));
    }
    window.addEventListener("hashchange", openExample);
    return () => {
      window.removeEventListener("hashchange", openExample);
      clearTimeout(hideNotice.current);
    };
  }, []);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("コピーしました");
    } catch {
      setNotice("コピーできませんでした");
    }
    clearTimeout(hideNotice.current);
    hideNotice.current = window.setTimeout(() => setNotice(""), 1800);
  }

  function select(
    next: Mode,
    value = inputs[next],
    phase: Form["phase"] = "submitted",
  ) {
    setForm({
      ...form,
      mode: next,
      offset: 0,
      inputs: { ...inputs, [next]: value },
      phase,
    });
  }
  function submit(changes: Partial<Pick<Form, "offset" | "lite">> = {}) {
    setForm({ ...form, ...changes, phase: "submitted" });
  }

  return (
    <>
      <fieldset className="modes" aria-label="検索方法">
        {(Object.keys(modes) as Mode[]).map((key) => (
          <button
            type="button"
            key={key}
            data-mode={key}
            aria-pressed={key === mode}
            onClick={() => select(key)}
          >
            <Icon name={modes[key].icon} />
            {modes[key].title}
          </button>
        ))}
      </fieldset>
      <div className="workspace">
        <section className="panel lookup" aria-label="検索">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="row">
              <label htmlFor="query" id="label">
                {label}
              </label>
              <label
                className="switch"
                title="読み仮名を省く yubin/lite を使用"
                hidden={mode !== "postal"}
              >
                <input
                  type="checkbox"
                  id="lite"
                  role="switch"
                  aria-checked={lite}
                  checked={lite}
                  onChange={(event) =>
                    submit({ lite: event.currentTarget.checked })
                  }
                />
                軽量版
              </label>
            </div>
            <div className="entry">
              <div className="field">
                <span id="prefix" aria-hidden="true" hidden={mode !== "postal"}>
                  〒
                </span>
                <input
                  ref={query}
                  id="query"
                  value={input}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={256}
                  aria-labelledby="label"
                  inputMode={mode === "postal" ? "numeric" : "text"}
                  placeholder={examples[0]}
                  onInput={(event) => {
                    const value = event.currentTarget.value;
                    const composing = (event.nativeEvent as InputEvent)
                      .isComposing;
                    // 同じイベントループ内で前の候補をクリックしても入力を上書きしない。
                    flushSync(() =>
                      select(mode, value, composing ? "composing" : "typing"),
                    );
                  }}
                  onCompositionEnd={(event) =>
                    select(mode, event.currentTarget.value, "typing")
                  }
                />
                <button
                  type="button"
                  id="erase"
                  hidden={!input}
                  aria-label="入力を消去"
                  onClick={() => {
                    select(mode, "");
                    query.current?.focus();
                  }}
                >
                  <Icon name="clear" />
                </button>
              </div>
              <button type="submit" className="submit">
                <Icon name="search" />
                検索
              </button>
            </div>
            <div className="examples" id="samples">
              <span>入力例</span>
              {examples.map((text) => (
                <button
                  type="button"
                  key={text}
                  onClick={() => select(mode, text)}
                >
                  {text}
                </button>
              ))}
            </div>
          </form>
          <div className="results">
            <div className="row">
              <h2>検索結果</h2>
              <span
                className="timing"
                title="辞書のダウンロード時間を除いた関数の実行時間"
              >
                <Icon name="time" />
                <span id="elapsed">
                  {!result
                    ? "—"
                    : result.ms < 0.01
                      ? "< 0.01 ms"
                      : `${result.ms.toFixed(2)} ms`}
                </span>
              </span>
            </div>
            <div id="output" aria-live="polite">
              {result ? (
                <Results
                  result={result}
                  disabled={disabled}
                  copy={copy}
                  select={select}
                  goToPage={(offset) => submit({ offset })}
                />
              ) : (
                <p className="hint">
                  {error
                    ? "辞書を読み込めませんでした。ページを再読み込みしてください。"
                    : !search.input.trim()
                      ? `${modes[search.mode].label}を入力してください。`
                      : "辞書を読み込んでいます…"}
                </p>
              )}
            </div>
          </div>
        </section>
        <Editor code={snippet(search)} json={json} copy={copy} />
      </div>
      <output id="notice">{notice}</output>
    </>
  );
}

const root = document.getElementById("playground");
const credits = document.getElementById("credits");
const dialog = document.querySelector("dialog");
if (!root || !credits || !dialog)
  throw new Error("Missing Playground elements");
createRoot(root).render(<Playground />);
credits.onclick = () => dialog.showModal();
