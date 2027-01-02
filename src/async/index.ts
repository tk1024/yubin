import type { Address } from "../types";
import { createClient } from "./client";

export type { Address, JigyosyoAddress, KenAllAddress } from "../types";

const client = createClient<string, Address | null>(
  () =>
    new Worker(new URL("./yubin.worker.mjs", import.meta.url), {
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
