type Reply<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** 入口ごとに Worker を再利用し、待機中に中断された検索は送信しない。 */
export function createClient<Input, Output>(spawn: () => Worker) {
  type Job = { input: Input | null; finish(reply: Reply<Output>): void };
  const queue = new Set<Job>();
  let active: Job | undefined;
  let worker: Worker | undefined;
  let warm: Promise<void> | undefined;

  function stop(error: unknown) {
    worker?.terminate();
    worker = undefined;
    active = undefined;
    warm = undefined;
    for (const job of queue) job.finish({ ok: false, error });
    queue.clear();
  }

  function sendNext() {
    if (active || !worker) return;
    for (const job of queue) {
      active = job;
      try {
        worker.postMessage(job.input);
        return;
      } catch (error) {
        queue.delete(job);
        active = undefined;
        job.finish({ ok: false, error });
      }
    }
  }

  function start() {
    const current = spawn();
    current.onmessage = ({ data }: MessageEvent<Reply<Output>>) => {
      if (worker !== current || !active) return;
      queue.delete(active);
      active.finish(data);
      active = undefined;
      sendNext();
    };
    current.onerror = (event) => {
      if (worker !== current) return;
      event.preventDefault();
      stop(event.error ?? new Error(event.message || "Worker failed"));
    };
    current.onmessageerror = () => {
      if (worker === current)
        stop(new DOMException("Invalid Worker response", "DataCloneError"));
    };
    return current;
  }

  function enqueue(input: Input | null, signal?: AbortSignal) {
    return new Promise<Output>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      worker ??= start();
      const job: Job = {
        input,
        finish(reply) {
          signal?.removeEventListener("abort", abort);
          if (reply.ok) resolve(reply.value);
          else reject(reply.error);
        },
      };
      function abort() {
        // 送信済みなら応答を受け取るまで枠を残し、次の検索に混ぜない。
        if (active !== job) queue.delete(job);
        reject(signal?.reason);
      }
      signal?.addEventListener("abort", abort, { once: true });
      queue.add(job);
      sendNext();
    });
  }

  return {
    request(input: Input, signal?: AbortSignal) {
      return enqueue(input, signal);
    },
    preload() {
      if (!warm) {
        const task = enqueue(null).then(() => undefined);
        warm = task;
        task.catch(() => {
          if (warm === task) warm = undefined;
        });
      }
      return warm;
    },
    terminate() {
      stop(new DOMException("Worker terminated", "AbortError"));
    },
  };
}
