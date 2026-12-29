const { parentPort } = require("node:worker_threads");
const { deflateAsync } = require("@gfx/zopfli");

// WASM の圧縮処理は同期的にCPUを使うため、ワーカーごとに1件ずつ処理する。
parentPort.on("message", async (raw) => {
  const compressed = await deflateAsync(raw, { numiterations: 5 });
  parentPort.postMessage(compressed, [compressed.buffer]);
});
