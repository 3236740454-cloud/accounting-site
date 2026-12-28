import type { QueueCandidate } from '@accounting/core';
import { createMemoryExecutor, type MemoryExecutor, type SqlExecutor } from '@accounting/db';
import { createApp } from '../src/app';
import type { LoginRateLimiter } from '../src/security';

/** 固定测试时钟：2026-12-28 12:00 Asia/Shanghai（= 04:00Z）。 */
export const TEST_NOW = new Date('2026-12-28T04:00:00.000Z');

export interface HarnessOptions {
  candidates?: QueueCandidate[];
  secret?: string;
  iterations?: number;
  now?: Date | string;
  limiter?: LoginRateLimiter;
  /** 用包装器包住内存执行器（如模拟并发 ON CONFLICT 冲突）；默认直接使用内存执行器。 */
  wrapDb?: (inner: MemoryExecutor) => SqlExecutor;
}

export interface RequestOptions {
  method?: string;
  cookie?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface RegisterResult {
  res: Response;
  cookie: string;
  email: string;
}

export interface Harness {
  db: MemoryExecutor;
  app: ReturnType<typeof createApp>;
  clock: { now: Date };
  candidates: QueueCandidate[];
  setNow(value: string | Date): void;
  request(path: string, options?: RequestOptions): Promise<Response>;
  readJson<T = any>(res: Response): Promise<T>;
  cookieOf(res: Response): string;
  register(email?: string, password?: string, displayName?: string): Promise<RegisterResult>;
  login(email: string, password?: string): Promise<{ res: Response; cookie: string }>;
  /** 通过 POST /api/queue/add 入队一个 pending 项，返回 queueItemId。 */
  addPending(
    cookie: string,
    questionId: string,
    origin?: 'pin' | 'search' | 'mistake',
  ): Promise<{ queueItemId: string; questionId: string }>;
  getToday(cookie: string): Promise<any>;
  review(cookie: string, overrides: Record<string, unknown> & { questionId: string }): Promise<Response>;
}

/** 从 Set-Cookie 里取 `sid=<token>`（Node 24 的 Headers.getSetCookie 支持多值）。 */
export function sidFromSetCookie(res: Response): string {
  const list =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') ?? ''];
  for (const raw of list) {
    const match = /(?:^|[,\s])sid=([^;,\s]+)/.exec(raw);
    if (match) return `sid=${match[1]}`;
  }
  return '';
}

export function createHarness(options: HarnessOptions = {}): Harness {
  const db = createMemoryExecutor();
  const executor = options.wrapDb ? options.wrapDb(db) : db;
  const initialNow = options.now ?? TEST_NOW;
  const clock = { now: initialNow instanceof Date ? new Date(initialNow.getTime()) : new Date(initialNow) };
  const candidates: QueueCandidate[] = options.candidates ?? [];
  const app = createApp({
    db: executor,
    now: () => clock.now,
    secret: options.secret ?? 'test-cron-secret',
    candidates: async () => candidates,
    iterations: options.iterations ?? 1000,
    limiter: options.limiter,
  });

  let emailSeq = 0;
  const nextEmail = (): string => {
    emailSeq += 1;
    return `user${emailSeq}@example.com`;
  };

  const request = async (path: string, opts: RequestOptions = {}): Promise<Response> => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.cookie) headers.cookie = opts.cookie;
    let body: string | undefined;
    if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers['content-type'] = headers['content-type'] ?? 'application/json';
    }
    const method = opts.method ?? (body !== undefined ? 'POST' : 'GET');
    return app.request(path, { method, headers, body });
  };

  const readJson = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

  const register = async (
    email?: string,
    password = 'password123',
    displayName = '测试用户',
  ): Promise<RegisterResult> => {
    const addr = email ?? nextEmail();
    const res = await request('/api/auth/register', {
      method: 'POST',
      body: { email: addr, password, displayName },
    });
    const cookie = sidFromSetCookie(res);
    return { res, cookie, email: addr };
  };

  const login = async (email: string, password = 'password123'): Promise<{ res: Response; cookie: string }> => {
    const res = await request('/api/auth/login', { method: 'POST', body: { email, password } });
    return { res, cookie: sidFromSetCookie(res) };
  };

  const addPending = async (
    cookie: string,
    questionId: string,
    origin: 'pin' | 'search' | 'mistake' = 'pin',
  ): Promise<{ queueItemId: string; questionId: string }> => {
    const res = await request('/api/queue/add', { cookie, body: { questionId, origin } });
    const json = await readJson(res);
    if (res.status !== 200 || !json?.item) {
      throw new Error(`addPending failed: ${res.status} ${JSON.stringify(json)}`);
    }
    return { queueItemId: json.item.queueItemId as string, questionId };
  };

  const getToday = async (cookie: string): Promise<any> => {
    const res = await request('/api/queue/today', { cookie });
    if (res.status !== 200) throw new Error(`getToday failed: ${res.status} ${await res.text()}`);
    return readJson(res);
  };

  const review = async (
    cookie: string,
    overrides: Record<string, unknown> & { questionId: string },
  ): Promise<Response> => {
    const body: Record<string, unknown> = {
      queueItemId: null,
      rating: 3,
      correct: true,
      elapsedMs: 41200,
      idempotencyKey: `idem-${Math.random().toString(36).slice(2)}-${Date.now()}`,
      ...overrides,
    };
    return request('/api/review', { cookie, body });
  };

  return {
    db,
    app,
    clock,
    candidates,
    setNow(value: string | Date) {
      clock.now = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    },
    request,
    readJson,
    cookieOf: sidFromSetCookie,
    register,
    login,
    addPending,
    getToday,
    review,
  };
}

/** 3 条测试候选（会计科目，高/中/低权重），供 ensure 相关用例使用。 */
export const SAMPLE_CANDIDATES: QueueCandidate[] = [
  { questionId: 'q.acc.001', subject: 'accounting', difficulty: 0.3, examWeight: 0.9, kpIds: ['kp.acc.1'] },
  { questionId: 'q.acc.002', subject: 'accounting', difficulty: 0.5, examWeight: 0.7, kpIds: ['kp.acc.2'] },
  { questionId: 'q.acc.003', subject: 'accounting', difficulty: 0.7, examWeight: 0.5, kpIds: ['kp.acc.3'] },
];
