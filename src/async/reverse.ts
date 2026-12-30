import type {
  ReverseOptions as Options,
  PostalCodeResult,
  resolvePostalCode as search,
} from "../reverse";
import { createClient } from "./client";

export type { PostalCandidate, PostalCodeResult } from "../reverse";
export type ReverseOptions = Options & { signal?: AbortSignal };

const client = createClient<Parameters<typeof search>, PostalCodeResult>(
  () =>
    new Worker(new URL("./yubin-reverse.worker.mjs", import.meta.url), {
      type: "module",
    }),
);

export const preload = client.preload;
export const terminate = client.terminate;

export function resolvePostalCode(
  input: string,
  { companyName, signal }: ReverseOptions = {},
) {
  return client.request([input, { companyName }], signal);
}

export async function getPostalCode(input: string, options?: ReverseOptions) {
  return (await resolvePostalCode(input, options)).postalCode;
}
