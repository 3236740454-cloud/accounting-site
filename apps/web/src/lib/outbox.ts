/**
 * 作答提交外发队列（05 §4 / 02 §4）：
 * - localStorage key `outbox:v1` 持久化，刷新不丢；
 * - FIFO 重放，条目携带幂等 idempotencyKey（服务端 I-03 只生效一次）；
 * - 提交成功（含 replayed:true）即出队，失败保留并等待下一轮；
 * - online 事件 + 定时器自动 flush；也可手动 enqueue / flush。
 */
import type { Rating, ReviewRequest, ReviewResponse } from '@accounting/contracts';
import { api } from './api';
import { isoNow } from './clock';

export const OUTBOX_STORAGE_KEY = 'outbox:v1';
export const OUTBOX_FLUSH_INTERVAL_MS = 30_000;

export interface OutboxEntry {
  idempotencyKey: string;
  questionId: string;
  queueItemId: string | null;
  rating: Rating;
  correct: boolean;
  elapsedMs: number;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export type OutboxEvent =
  | { type: 'enqueued'; entry: OutboxEntry; size: number }
  | {
      type: 'dequeued';
      entry: OutboxEntry;
      response: ReviewResponse;
      replayed: boolean;
      size: number;
    }
  | { type: 'failed'; entry: OutboxEntry; error: string; size: number }
  | { type: 'flushed'; size: number };

export interface FlushResult {
  attempted: number;
  succeeded: number;
  failed: number;
  remaining: number;
}

export type ReviewSubmitFn = (input: ReviewRequest) => Promise<ReviewResponse>;

export interface AutoFlushOptions {
  submit?: ReviewSubmitFn;
  intervalMs?: number;
  /** 启动时立刻尝试一次（默认 true）。 */
  flushOnStart?: boolean;
}

/* ------------------------------------------------------------------ */
/* 存储层：storage 不可用（SSR / 隐私模式 / 配额满）时退回内存，避免崩溃     */
/* ------------------------------------------------------------------ */

let memoryEntries: OutboxEntry[] | null = null;
const listeners = new Set<(event: OutboxEvent) => void>();
let inflight: Promise<FlushResult> | null = null;

function getStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function normalizeEntry(raw: unknown): OutboxEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const idempotencyKey = typeof r.idempotencyKey === 'string' ? r.idempotencyKey : '';
  const questionId = typeof r.questionId === 'string' ? r.questionId : '';
  const rating = r.rating;
  if (!idempotencyKey || !questionId) return null;
  if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) return null;
  if (typeof r.correct !== 'boolean') return null;
  if (typeof r.elapsedMs !== 'number' || !Number.isFinite(r.elapsedMs) || r.elapsedMs < 0) {
    return null;
  }
  return {
    idempotencyKey,
    questionId,
    queueItemId:
      typeof r.queueItemId === 'string' && r.queueItemId.length > 0 ? r.queueItemId : null,
    rating,
    correct: r.correct,
    elapsedMs: Math.trunc(r.elapsedMs),
    enqueuedAt: typeof r.enqueuedAt === 'string' ? r.enqueuedAt : '',
    attempts:
      typeof r.attempts === 'number' && Number.isFinite(r.attempts) && r.attempts >= 0
        ? Math.trunc(r.attempts)
        : 0,
    lastError: typeof r.lastError === 'string' ? r.lastError : null,
  };
}

function writeOutbox(entries: OutboxEntry[]): void {
  if (memoryEntries) {
    memoryEntries = entries.slice();
    return;
  }
  const storage = getStorage();
  if (!storage) {
    memoryEntries = entries.slice();
    return;
  }
  try {
    storage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    memoryEntries = entries.slice();
  }
}

/** 读取完整队列（FIFO 顺序，队头在前）。损坏的数据会被忽略。 */
export function readOutbox(): OutboxEntry[] {
  if (memoryEntries) return memoryEntries.slice();
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: OutboxEntry[] = [];
    for (const item of parsed) {
      const entry = normalizeEntry(item);
      if (entry) out.push(entry);
    }
    return out;
  } catch {
    return [];
  }
}

function emit(event: OutboxEvent): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(event);
    } catch {
      /* 单个订阅者出错不影响其它订阅者 */
    }
  }
}

/* ------------------------------------------------------------------ */
/* 公开 API                                                            */
/* ------------------------------------------------------------------ */

/** 当前待重放条数。 */
export function size(): number {
  return readOutbox().length;
}

/** 订阅队列变化事件；返回取消订阅函数。 */
export function subscribe(listener: (event: OutboxEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 入队一条失败的作答提交。幂等：同 idempotencyKey 已存在时直接返回已有条目，不重复入队。
 * 入队即写入 localStorage（刷新不丢）。
 */
export function enqueueReview(input: ReviewRequest): OutboxEntry {
  const entries = readOutbox();
  const existing = entries.find((e) => e.idempotencyKey === input.idempotencyKey);
  if (existing) return existing;
  const entry: OutboxEntry = {
    idempotencyKey: input.idempotencyKey,
    questionId: input.questionId,
    queueItemId: input.queueItemId ?? null,
    rating: input.rating,
    correct: input.correct,
    elapsedMs: Math.max(0, Math.trunc(input.elapsedMs)),
    enqueuedAt: isoNow(),
    attempts: 0,
    lastError: null,
  };
  entries.push(entry);
  writeOutbox(entries);
  emit({ type: 'enqueued', entry, size: entries.length });
  return entry;
}

export function toReviewRequest(entry: OutboxEntry): ReviewRequest {
  return {
    questionId: entry.questionId,
    queueItemId: entry.queueItemId,
    rating: entry.rating,
    correct: entry.correct,
    elapsedMs: entry.elapsedMs,
    idempotencyKey: entry.idempotencyKey,
  };
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  try {
    return String(err);
  } catch {
    return 'unknown error';
  }
}

function defaultSubmit(input: ReviewRequest): Promise<ReviewResponse> {
  return api.submitReview(input);
}

async function runFlush(submit: ReviewSubmitFn): Promise<FlushResult> {
  const snapshot = readOutbox();
  let succeeded = 0;
  let failed = 0;

  for (const entry of snapshot) {
    try {
      const response = await submit(toReviewRequest(entry));
      // 成功（replayed:true 同样视为已在服务端生效）→ 出队；按 key 精确删除，不覆盖期间新入队的条目
      const after = readOutbox().filter((e) => e.idempotencyKey !== entry.idempotencyKey);
      writeOutbox(after);
      succeeded += 1;
      emit({
        type: 'dequeued',
        entry,
        response,
        replayed: response.replayed === true,
        size: after.length,
      });
    } catch (err) {
      failed += 1;
      const message = describeError(err);
      const after = readOutbox().map((e) =>
        e.idempotencyKey === entry.idempotencyKey
          ? { ...e, attempts: e.attempts + 1, lastError: message }
          : e,
      );
      writeOutbox(after);
      const updated = after.find((e) => e.idempotencyKey === entry.idempotencyKey) ?? entry;
      emit({ type: 'failed', entry: updated, error: message, size: after.length });
      // FIFO：队头失败即停止本轮，等待下一次重试
      break;
    }
  }

  const remaining = readOutbox().length;
  emit({ type: 'flushed', size: remaining });
  return { attempted: snapshot.length, succeeded, failed, remaining };
}

/**
 * 按 FIFO 重放队列。并发调用共享同一个进行中的 flush（single-flight）。
 * 默认使用真实 api.submitReview；FeedPage 在 mock 模式下传入 mock 客户端方法。
 */
export function flush(submit: ReviewSubmitFn = defaultSubmit): Promise<FlushResult> {
  if (inflight) return inflight;
  const pending = runFlush(submit).finally(() => {
    if (inflight === pending) inflight = null;
  });
  inflight = pending;
  return pending;
}

/**
 * 启动自动重放：window `online` 事件 + 定时器（默认 30s）。
 * 队列为空或 navigator.onLine === false 时跳过。返回停止函数。
 */
export function startAutoFlush(options: AutoFlushOptions = {}): () => void {
  if (typeof window === 'undefined') return () => {};
  const intervalMs = options.intervalMs ?? OUTBOX_FLUSH_INTERVAL_MS;
  const submit = options.submit ?? defaultSubmit;

  const attempt = (): void => {
    if (readOutbox().length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void flush(submit).catch(() => {
      /* runFlush 内部已按条捕获，这里只兜底 */
    });
  };

  const onOnline = (): void => attempt();
  window.addEventListener('online', onOnline);
  const timer = window.setInterval(attempt, intervalMs);
  if (options.flushOnStart !== false) attempt();

  return () => {
    window.removeEventListener('online', onOnline);
    window.clearInterval(timer);
  };
}

/** 清空队列（测试/登出时使用）。 */
export function clearOutbox(): void {
  memoryEntries = null;
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(OUTBOX_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  emit({ type: 'flushed', size: 0 });
}

/** 仅供测试：重置内存态与订阅者。 */
export function __resetOutboxForTests(): void {
  memoryEntries = null;
  inflight = null;
  listeners.clear();
  clearOutbox();
}
