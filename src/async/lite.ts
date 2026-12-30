import type { LiteAddress } from "../types";
import { createClient } from "./client";

export type { LiteAddress } from "../types";

const client = createClient<string, LiteAddress | null>(
  () =>
    new Worker(new URL("./yubin-lite.worker.mjs", import.meta.url), {
      type: "module",
    }),
);

export const preload = client.preload;
export const terminate = client.terminate;

export function getAddress(
  postalCode: string,
  options?: { signal?: AbortSignal },
) {
  return client.request(postalCode, options?.signal);
}
