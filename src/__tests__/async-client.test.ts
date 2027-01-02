import { expect, it, vi } from "vitest";
import { createClient } from "../async/client";

// 送信と応答を別々に進めて、中断や障害の発生順を固定する。
function fakeWorker() {
  return {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: (_event: { data: unknown }) => {},
    onerror: (_event: { error: Error; preventDefault(): void }) => {},
    onmessageerror: () => {},
    reply(value?: string) {
      this.onmessage({ data: { ok: true, value } });
    },
  };
}

function setup() {
  const first = fakeWorker();
  const second = fakeWorker();
  const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValue(second);
  const client = createClient<string, string>(spawn);
  return { first, second, spawn, client };
}

it("初回の事前展開を共有し、検索を1件ずつ受け付ける", async () => {
  const { first, spawn, client } = setup();
  expect(spawn).not.toHaveBeenCalled();
  const preload = client.preload();
  const again = client.preload();
  const a = client.request("中央");
  const b = client.request("中央区");
  expect(first.postMessage.mock.calls).toEqual([[null]]);
  first.reply();
  await Promise.all([preload, again, client.preload()]);
  expect(first.postMessage.mock.calls).toEqual([[null], ["中央"]]);
  first.reply("1");
  expect(first.postMessage).toHaveBeenLastCalledWith("中央区");
  first.reply("2");
  await expect(Promise.all([a, b])).resolves.toEqual(["1", "2"]);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it("中断済みなら Worker を起動せず、待機中の中断は送信しない", async () => {
  const { first, spawn, client } = setup();
  const reason = new Error("中断");
  await expect(client.request("京", AbortSignal.abort(reason))).rejects.toBe(
    reason,
  );
  expect(spawn).not.toHaveBeenCalled();
  const controller = new AbortController();
  const a = client.request("東");
  const b = client.request("東京", controller.signal);
  const c = client.request("東京都");
  controller.abort(reason);
  await expect(b).rejects.toBe(reason);
  first.reply("1");
  first.reply("3");
  expect(first.postMessage.mock.calls).toEqual([["東"], ["東京都"]]);
  await expect(Promise.all([a, c])).resolves.toEqual(["1", "3"]);
});

it("送信後の中断はすぐに拒否し、その応答で次の検索を解決しない", async () => {
  const { first, client } = setup();
  const controller = new AbortController();
  const a = client.request("東", controller.signal);
  const b = client.request("東京");
  controller.abort();
  await expect(a).rejects.toMatchObject({ name: "AbortError" });
  expect(first.postMessage).toHaveBeenCalledTimes(1);
  first.reply("古い結果");
  expect(first.postMessage).toHaveBeenLastCalledWith("東京");
  first.reply("新しい結果");
  await expect(b).resolves.toBe("新しい結果");
});

it("検索エラーと送信例外をその依頼だけに返し、中断リスナーを解除する", async () => {
  const { first, client } = setup();
  const signal = new AbortController().signal;
  const remove = vi.spyOn(signal, "removeEventListener");
  const a = client.request("a", signal);
  const b = client.request("b", signal);
  const c = client.request("c", signal);
  const error = new RangeError("limit");
  const sendError = new Error("送信失敗");
  first.postMessage.mockImplementationOnce(() => {
    throw sendError;
  });
  first.onmessage({ data: { ok: false, error } });
  first.reply("3");
  await expect(a).rejects.toBe(error);
  await expect(b).rejects.toBe(sendError);
  await expect(c).resolves.toBe("3");
  expect(remove).toHaveBeenCalledTimes(3);
});

it("Worker の起動に失敗しても事前展開をやり直せる", async () => {
  const { second, client, spawn } = setup();
  spawn
    .mockReset()
    .mockImplementationOnce(() => {
      throw new Error("起動失敗");
    })
    .mockReturnValue(second);
  await expect(client.preload()).rejects.toThrow("起動失敗");
  const retry = client.preload();
  second.reply();
  await expect(retry).resolves.toBeUndefined();
});

it.each([
  "terminate",
  "error",
  "messageerror",
])("%s で保留中の依頼をすべて拒否し、再起動後は古い通知を無視する", async (kind) => {
  const { first, second, client, spawn } = setup();
  const pending = [client.preload(), client.request("東京")];
  const error = new Error("読込失敗");
  if (kind === "terminate") client.terminate();
  if (kind === "error") first.onerror({ error, preventDefault: vi.fn() });
  if (kind === "messageerror") first.onmessageerror();
  const next = client.preload();
  const search = client.request("大阪");
  for (const task of pending) {
    if (kind === "error") await expect(task).rejects.toBe(error);
    else
      await expect(task).rejects.toMatchObject({
        name: kind === "terminate" ? "AbortError" : "DataCloneError",
      });
  }
  expect(first.terminate).toHaveBeenCalledTimes(1);
  first.reply();
  first.onerror({ error, preventDefault: vi.fn() });
  first.onmessageerror();
  expect(second.postMessage.mock.calls).toEqual([[null]]);
  second.reply();
  await next;
  second.reply("大阪府");
  await expect(search).resolves.toBe("大阪府");
  expect(spawn).toHaveBeenCalledTimes(2);
});
