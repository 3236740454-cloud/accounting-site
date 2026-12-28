/** 学习路线本地勾选（05 §6.2：v1 不上服务端，仅 localStorage）。 */

export const ROUTE_CHECKED_STORAGE_KEY = 'comprehensive:route:v1';

function safeStorage(): Storage | undefined {
  try {
    if (typeof window === 'undefined') return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readCheckedIds(storage: Storage | undefined = safeStorage()): Set<string> {
  try {
    const raw = storage?.getItem(ROUTE_CHECKED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    }
  } catch {
    // 隐私模式 / 损坏数据：按空集处理
  }
  return new Set();
}

export function writeCheckedIds(ids: Iterable<string>, storage: Storage | undefined = safeStorage()): void {
  try {
    storage?.setItem(ROUTE_CHECKED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // 隐私模式 / 配额不足：忽略，不影响页面
  }
}
