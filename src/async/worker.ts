// Workerごとに同期版と同じキャッシュを使い、辞書はメインスレッドへ返さない。
export function serve<T>(search: (input: T) => unknown, preload: () => void) {
  self.onmessage = ({ data }: MessageEvent<T | null>) => {
    try {
      let value: unknown;
      if (data === null) preload();
      else value = search(data);
      self.postMessage({ ok: true, value });
    } catch (error) {
      self.postMessage({ ok: false, error });
    }
  };
}

// 通常の町域と事業所では別の辞書を展開する。両方の検索経路を一度ずつ通す。
export function servePostal(getAddress: (code: string) => unknown) {
  serve(getAddress, () => {
    getAddress("1000001");
    getAddress("0608611");
  });
}
