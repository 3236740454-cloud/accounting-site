import { useCallback, useEffect, useRef, useState } from 'react';

export type AsyncStatus = 'loading' | 'success' | 'error';

export interface AsyncDataState<T> {
  data: T | null;
  status: AsyncStatus;
  error: string | null;
  /** 重新请求（保留上一次数据，进入 loading）。 */
  reload: () => void;
}

/**
 * 轻量异步数据 hook：AbortSignal 取消、保留上次数据、reload 重试。
 * 不依赖 QueryClientProvider，便于组件在测试里直接挂载。
 */
export function useAsyncData<T>(fetcher: (signal: AbortSignal) => Promise<T>, deps: unknown[] = []): AsyncDataState<T> {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const [state, setState] = useState<{ data: T | null; status: AsyncStatus; error: string | null }>({
    data: null,
    status: 'loading',
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setState((prev) => ({ data: prev.data, status: 'loading', error: null }));
    fetcherRef
      .current(controller.signal)
      .then((data) => {
        if (alive) setState({ data, status: 'success', error: null });
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        const message = err instanceof Error && err.message ? err.message : '加载失败';
        setState((prev) => ({ data: prev.data, status: 'error', error: message }));
      });
    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data: state.data, status: state.status, error: state.error, reload };
}
