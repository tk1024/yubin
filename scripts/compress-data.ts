import { deepStrictEqual } from "node:assert";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { deflateSync, inflateSync } from "fflate";

type Compress = (raw: Uint8Array) => Promise<Uint8Array>;
type Job = {
  raw: Uint8Array;
  resolve: (bytes: Uint8Array) => void;
  reject: (err: Error) => void;
};

export async function withCompression<T>(
  build: (compress: Compress) => Promise<T>,
) {
  const workers: Worker[] = [];
  const idle: Worker[] = [];
  const pending: Job[] = [];
  const active = new Map<Worker, Job>();
  const limit = Math.min(8, availableParallelism());
  let failure: Error | undefined;
  function fail(error: Error) {
    failure = error;
    for (const job of active.values()) job.reject(error);
    for (const job of pending.splice(0)) job.reject(error);
    active.clear();
  }
  function dispatch(worker: Worker) {
    const job = pending.shift();
    if (!job) {
      idle.push(worker);
      return;
    }
    active.set(worker, job);
    worker.postMessage(job.raw);
  }
  const compress: Compress = (raw) =>
    new Promise((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      pending.push({ raw, resolve, reject });
      let worker = idle.pop();
      if (!worker) {
        if (workers.length >= limit) return;
        const created = new Worker(join(__dirname, "zopfli-worker.cjs"));
        workers.push(created);
        created.on("error", fail);
        created.on("exit", (code) => {
          if (active.has(created))
            fail(new Error(`Zopfli worker exited (${code})`));
        });
        created.on("message", (bytes: Uint8Array) => {
          const job = active.get(created);
          if (!job) return;
          active.delete(created);
          job.resolve(bytes);
          dispatch(created);
        });
        worker = created;
      }
      dispatch(worker);
    });
  try {
    return await build(compress);
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}

export async function compressChunks(
  chunks: Record<string, Uint8Array>,
  compress: Compress,
) {
  const entries = await Promise.all(
    Object.entries(chunks).map(async ([key, original]) => {
      const raw = inflateSync(original);
      const candidate = await compress(raw);
      if (candidate.length >= original.length) return [key, original] as const;
      deepStrictEqual(inflateSync(candidate), raw);
      return [key, candidate] as const;
    }),
  );
  return Object.fromEntries(entries);
}

// ZIP内部の各ファイルも、従来のDEFLATEのほうが小さければそちらを採用する。
export function smallestDeflate(compress: Compress): Compress {
  return async (raw) => {
    const original = deflateSync(raw);
    const candidate = await compress(raw);
    return candidate.length < original.length ? candidate : original;
  };
}
