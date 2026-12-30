import type {
  SuggestOptions as Options,
  SuggestResult,
  suggest as search,
} from "../suggest";
import { createClient } from "./client";

export type { SuggestItem, SuggestLevel, SuggestResult } from "../suggest";
export type SuggestOptions = Options & { signal?: AbortSignal };

const client = createClient<Parameters<typeof search>, SuggestResult>(
  () =>
    new Worker(new URL("./yubin-suggest.worker.mjs", import.meta.url), {
      type: "module",
    }),
);

export const preload = client.preload;
export const terminate = client.terminate;

export function suggest(
  input: string,
  { limit, offset, signal }: SuggestOptions = {},
) {
  return client.request([input, { limit, offset }], signal);
}
