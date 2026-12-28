/**
 * lib/outbox.ts 单元测试：持久化、幂等入队、FIFO 重放、replayed 出队、失败保留、自动 flush。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewRequest, ReviewResponse } from '@accounting/contracts';
import {
  __resetOutboxForTests,
  enqueueReview,
  flush,
  OUTBOX_FLUSH_INTERVAL_MS,
  OUTBOX_STORAGE_KEY,
  readOutbox,
  size,
  startAutoFlush,
  subscribe,
} from '../../../lib/outbox';
import type { OutboxEvent } from '../../../lib/outbox';

function makeRequest(key: string, questionId = 'q.test.0001'): ReviewRequest {
  return {
    questionId,
    queueItemId: 'qi-0001',
    rating: 3,
    correct: true,
    elapsedMs: 4200,
    idempotencyKey: key,
  };
}

function makeResponse(replayed: boolean, answered = 1): ReviewResponse {
  return {
    ok: true,
    replayed,
    state: {
      state: 1,
      stability: 1,
      difficulty: 5,
      reps: 1,
      lapses: 0,
      nextDueAt: '2026-12-29T00:00:00.000Z',
      lastReviewAt: '2026-12-28T00:00:00.000Z',
      elapsedDays: 0,
      scheduledDays: 1,
      lastRating: 3,
    },
    nextDueAt: '2026-12-29T00:00:00.000Z',
    today: { dayKey: '2026-12-28', answered, cap: 150 },
  };
}

beforeEach(() => {
  __resetOutboxForTests();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('outbox 入队与持久化', () => {
  it('enqueue 写入 localStorage 的 outbox:v1（FIFO 顺序），刷新（重新加载模块）后不丢', async () => {
    enqueueReview(makeRequest('key-1', 'q.test.0001'));
    enqueueReview(makeRequest('key-2', 'q.test.0002'));

    expect(size()).toBe(2);
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw as string) as Array<{ idempotencyKey: string }>;
    expect(parsed.map((e) => e.idempotencyKey)).toEqual(['key-1', 'key-2']);

    // 模拟刷新：重置模块单例，让新模块实例只从 localStorage 读取
    vi.resetModules();
    const fresh = await import('../../../lib/outbox');
    const restored = fresh.readOutbox();
    expect(restored.map((e) => e.idempotencyKey)).toEqual(['key-1', 'key-2']);
    expect(restored[0]).toMatchObject({
      questionId: 'q.test.0001',
      queueItemId: 'qi-0001',
      rating: 3,
      correct: true,
      elapsedMs: 4200,
    });
    expect(fresh.size()).toBe(2);
  });

  it('同一 idempotencyKey 重复 enqueue 不重复入队（幂等）', () => {
    const first = enqueueReview(makeRequest('key-dup'));
    const second = enqueueReview(makeRequest('key-dup'));
    expect(second).toEqual(first);
    expect(size()).toBe(1);
  });

  it('损坏的 localStorage 内容被忽略，不崩溃', () => {
    localStorage.setItem(OUTBOX_STORAGE_KEY, '{not valid json');
    expect(readOutbox()).toEqual([]);
    expect(size()).toBe(0);

    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify([{ idempotencyKey: 1 }, 'x']));
    expect(readOutbox()).toEqual([]);
  });
});

describe('outbox FIFO 重放', () => {
  it('按 FIFO 顺序重放；成功出队；replayed:true 也出队', async () => {
    enqueueReview(makeRequest('k1', 'q.1'));
    enqueueReview(makeRequest('k2', 'q.2'));
    enqueueReview(makeRequest('k3', 'q.3'));

    const order: string[] = [];
    const responses = new Map<string, ReviewResponse>([
      ['k1', makeResponse(false, 1)],
      ['k2', makeResponse(true, 2)], // 服务端已处理过：replayed:true 同样出队
      ['k3', makeResponse(false, 3)],
    ]);
    const submit = vi.fn(async (req: ReviewRequest): Promise<ReviewResponse> => {
      order.push(req.idempotencyKey);
      return responses.get(req.idempotencyKey) ?? makeResponse(false);
    });

    const result = await flush(submit);

    expect(order).toEqual(['k1', 'k2', 'k3']);
    expect(result).toEqual({ attempted: 3, succeeded: 3, failed: 0, remaining: 0 });
    expect(size()).toBe(0);
    expect(readOutbox()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(OUTBOX_STORAGE_KEY) as string)).toEqual([]);
  });

  it('dequeued 事件携带原始 entry 与 replayed 标记', async () => {
    const events: OutboxEvent[] = [];
    const unsubscribe = subscribe((e) => events.push(e));

    enqueueReview(makeRequest('k-replayed', 'q.9'));
    const submit = vi.fn(async () => makeResponse(true, 5));
    await flush(submit);

    const dequeued = events.filter((e) => e.type === 'dequeued');
    expect(dequeued).toHaveLength(1);
    const ev = dequeued[0];
    if (ev && ev.type === 'dequeued') {
      expect(ev.replayed).toBe(true);
      expect(ev.entry.idempotencyKey).toBe('k-replayed');
      expect(ev.entry.questionId).toBe('q.9');
      expect(ev.response.today.answered).toBe(5);
      expect(ev.size).toBe(0);
    }
    expect(events.map((e) => e.type)).toEqual(['enqueued', 'dequeued', 'flushed']);
    unsubscribe();
  });

  it('失败保留：队头失败停止本轮，后续条目保留；记录 attempts 与 lastError；下次重试按 FIFO 成功', async () => {
    enqueueReview(makeRequest('k1', 'q.1'));
    enqueueReview(makeRequest('k2', 'q.2'));
    enqueueReview(makeRequest('k3', 'q.3'));

    const events: OutboxEvent[] = [];
    subscribe((e) => events.push(e));

    const failing = vi.fn(async (req: ReviewRequest): Promise<ReviewResponse> => {
      if (req.idempotencyKey === 'k1') throw new Error('network down');
      return makeResponse(false, 2);
    });

    const first = await flush(failing);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ attempted: 3, succeeded: 0, failed: 1, remaining: 3 });

    const afterFail = readOutbox();
    expect(afterFail.map((e) => e.idempotencyKey)).toEqual(['k1', 'k2', 'k3']);
    expect(afterFail[0]?.attempts).toBe(1);
    expect(afterFail[0]?.lastError).toBe('network down');
    expect(afterFail[1]?.attempts).toBe(0);
    expect(afterFail[1]?.lastError).toBeNull();
    expect(events.some((e) => e.type === 'failed' && e.error === 'network down')).toBe(true);

    // 下一轮恢复：仍按 FIFO 顺序重放全部并清空
    const order: string[] = [];
    const ok = vi.fn(async (req: ReviewRequest): Promise<ReviewResponse> => {
      order.push(req.idempotencyKey);
      return makeResponse(req.idempotencyKey === 'k1', 1); // k1 其实服务端已生效 → replayed
    });
    const second = await flush(ok);
    expect(order).toEqual(['k1', 'k2', 'k3']);
    expect(second).toEqual({ attempted: 3, succeeded: 3, failed: 0, remaining: 0 });
    expect(size()).toBe(0);
  });

  it('重放期间新入队的条目不会被成功出队的删除操作误删', async () => {
    enqueueReview(makeRequest('k1', 'q.1'));
    const submit = vi.fn(async (req: ReviewRequest): Promise<ReviewResponse> => {
      // 重放进行中，另一题失败入队
      enqueueReview(makeRequest('k-new', 'q.99'));
      return makeResponse(false, 1);
    });
    await flush(submit);
    expect(readOutbox().map((e) => e.idempotencyKey)).toEqual(['k-new']);
  });
});

describe('startAutoFlush 自动重放', () => {
  it('默认间隔常量存在且为 30s', () => {
    expect(OUTBOX_FLUSH_INTERVAL_MS).toBe(30_000);
  });

  it('online 事件触发 flush；stop 之后不再监听；flushOnStart 默认不触发空队列请求', async () => {
    const submit = vi.fn(async (req: ReviewRequest) => makeResponse(false, 1));
    // 队列为空时启动：不应发起任何提交
    const stopEmpty = startAutoFlush({ submit, intervalMs: 60_000 });
    expect(submit).not.toHaveBeenCalled();
    stopEmpty();

    enqueueReview(makeRequest('k-online', 'q.1'));
    const stop = startAutoFlush({ submit, intervalMs: 60_000, flushOnStart: false });
    expect(submit).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => {
      expect(submit).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      expect(size()).toBe(0);
    });
    expect(submit.mock.calls[0]?.[0]).toMatchObject({ idempotencyKey: 'k-online', questionId: 'q.1' });

    stop();
    enqueueReview(makeRequest('k-after-stop', 'q.2'));
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 20));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(size()).toBe(1);
  });

  it('定时器到点自动重放（flushOnStart:false）', async () => {
    vi.useFakeTimers();
    enqueueReview(makeRequest('k-timer', 'q.1'));
    const submit = vi.fn(async (_req: ReviewRequest) => makeResponse(false, 1));
    const stop = startAutoFlush({ submit, intervalMs: 1000, flushOnStart: false });
    expect(submit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(size()).toBe(0);
    stop();
  });
});
