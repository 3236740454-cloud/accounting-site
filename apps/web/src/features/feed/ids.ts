/** 幂等键生成：优先 crypto.randomUUID，降级为时间戳 + 随机串（唯一性足够用于 outbox 去重）。 */
export function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* ignore */
  }
  const rand = (): string => Math.random().toString(36).slice(2, 10);
  return `idem-${Date.now().toString(36)}-${rand()}-${rand()}`;
}
