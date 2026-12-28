import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  CronDailyRollResponseSchema,
  HealthResponseSchema,
} from '@accounting/contracts';
import { createHarness, SAMPLE_CANDIDATES } from './helpers';

const SECRET = 'test-cron-secret';

describe('GET /api/health', () => {
  it('无需鉴权：{ok:true, time}（Asia/Shanghai 时钟经 ISO 输出），no-store', async () => {
    const h = createHarness();
    const res = await h.request('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = HealthResponseSchema.parse(await res.json());
    expect(body).toEqual({ ok: true, time: '2026-12-28T04:00:00.000Z' });
  });
});

describe('POST /api/internal/cron/daily-roll', () => {
  it('错误/缺失 secret → 401，不写任何用户队列', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, secret: SECRET });
    await h.register();
    for (const headers of [
      undefined,
      { authorization: 'Bearer wrong-secret' },
      { authorization: SECRET },
      { authorization: `Bearer ${SECRET} extra` },
      { authorization: 'bearer test-cron-secret' },
    ] as Array<Record<string, string> | undefined>) {
      const res = await h.request('/api/internal/cron/daily-roll', {
        method: 'POST',
        headers,
      });
      expect(res.status).toBe(401);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('UNAUTHORIZED');
    }
    expect(h.db.state.daily_queue_items.length).toBe(0);
  });

  it('正确 secret：为全体用户 ensure 今日队列（幂等），CronDailyRollResponse 字段正确', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, secret: SECRET });
    const a = await h.register();
    const b = await h.register();

    const res = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    expect(res.status).toBe(200);
    const body = CronDailyRollResponseSchema.parse(await res.json());
    expect(body).toEqual({ dayKey: '2026-12-28', users: 2, added: 6, evicted: 0 });

    // 每个用户各 3 条 pending（全部候选）。
    const aToday = await h.getToday(a.cookie);
    const bToday = await h.getToday(b.cookie);
    expect(aToday.items.length).toBe(3);
    expect(bToday.items.length).toBe(3);
    expect(aToday.pendingCount).toBe(3);
    expect(bToday.pendingCount).toBe(3);

    // 重复调用：幂等（added 0，不产生重复 pending）。
    const again = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    expect(again.status).toBe(200);
    expect(CronDailyRollResponseSchema.parse(await again.json())).toEqual({
      dayKey: '2026-12-28',
      users: 2,
      added: 0,
      evicted: 0,
    });
    expect(h.db.state.daily_queue_items.length).toBe(6);
    expect((await h.getToday(a.cookie)).items.map((i: any) => i.questionId)).toEqual(
      aToday.items.map((i: any) => i.questionId),
    );
  });

  it('用户已自行 ensure 过：不重复加项；无用户时 users 0', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, secret: SECRET });
    const a = await h.register();
    await h.getToday(a.cookie); // 隐式 ensure
    const res = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    expect(CronDailyRollResponseSchema.parse(await res.json())).toEqual({
      dayKey: '2026-12-28',
      users: 1,
      added: 0,
      evicted: 0,
    });
    expect(h.db.state.daily_queue_items.length).toBe(3);

    const empty = createHarness({ candidates: SAMPLE_CANDIDATES, secret: SECRET });
    const res0 = await empty.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    expect(res0.status).toBe(200);
    expect(CronDailyRollResponseSchema.parse(await res0.json())).toEqual({
      dayKey: '2026-12-28',
      users: 0,
      added: 0,
      evicted: 0,
    });
  });

  it('服务端未配置 secret（空串）时一律 401（不因空 Bearer 放行）', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, secret: '' });
    const res = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: 'Bearer ' },
    });
    expect(res.status).toBe(401);
    const res2 = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: 'Bearer ' },
    });
    expect(res2.status).toBe(401);
    expect(h.db.state.daily_queue_items.length).toBe(0);
  });

  it('cron 不需要 sid：无 cookie 也能调用（仅凭 Bearer）', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, secret: SECRET });
    const res = await h.request('/api/internal/cron/daily-roll', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    expect(res.status).toBe(200);
  });
});

describe('鉴权中间件与统一错误体', () => {
  const PROTECTED_GET = [
    '/api/me',
    '/api/queue/today',
    '/api/stats/today',
    '/api/stats/week',
    '/api/stats/questions',
    '/api/mistakes',
    '/api/search/recent',
    '/api/settings',
    '/api/pins',
  ];
  const PROTECTED_POST = [
    '/api/queue/add',
    '/api/queue/skip',
    '/api/queue/serve',
    '/api/review',
    '/api/search/log',
    '/api/study/session',
    '/api/study/heartbeat',
    '/api/study/session/end',
    '/api/settings',
    '/api/pins',
  ];

  it('无 cookie 或伪造 sid：所有受保护端点 401 + {error:{code:"UNAUTHORIZED",message}} + no-store', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    for (const path of PROTECTED_GET) {
      const res = await h.request(path);
      expect(res.status, `${path} without cookie`).toBe(401);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const err = ApiErrorSchema.parse(await res.json());
      expect(err.error.code).toBe('UNAUTHORIZED');
      expect(typeof err.error.message).toBe('string');

      const bogus = await h.request(path, { cookie: 'sid=deadbeef0000000000000000' });
      expect(bogus.status, `${path} bogus sid`).toBe(401);
    }
    for (const path of PROTECTED_POST) {
      for (const cookie of [undefined, 'sid=deadbeef', 'sid='] as Array<string | undefined>) {
        const res = await h.request(path, {
          method: 'POST',
          cookie,
          body: path === '/api/settings' ? {} : undefined,
        });
        expect(res.status, `${path} POST without valid sid`).toBe(401);
      }
    }
    // 带有效 sid 但方法未定义（/api/settings 只有 GET/PATCH）→ 404 统一错误体。
    const { cookie } = await h.register();
    const wrongMethod = await h.request('/api/settings', { cookie, method: 'POST', body: {} });
    expect(wrongMethod.status).toBe(404);
    expect(ApiErrorSchema.parse(await wrongMethod.json()).error.code).toBe('NOT_FOUND');
  });

  it('公开路径：/api/auth/* 与 /api/health、/api/internal/* 不要求 sid（各自返回业务状态）', async () => {
    const h = createHarness({ secret: SECRET });
    expect((await h.request('/api/health')).status).toBe(200);
    // /api/auth/me 不在 auth 子路由（是 /api/me），无 cookie → 401
    expect((await h.request('/api/auth/me')).status).toBe(404);
    // login 无 cookie 可达：错误凭据 → 400/401 而非鉴权 401 由中间件产生
    const loginRes = await h.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: 'password123' },
    });
    expect(loginRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await loginRes.json()).error.code).toBe('BAD_CREDENTIALS');
    // logout 无 cookie → 401（路由自己读 session）
    expect((await h.request('/api/auth/logout', { method: 'POST' })).status).toBe(401);
    // /api/internal/cron/daily-roll 无 cookie 但错 secret → 401
    expect((await h.request('/api/internal/cron/daily-roll', { method: 'POST' })).status).toBe(401);
  });

  it('GET 响应统一 Cache-Control: no-store（含公开的 /api/health 与需要鉴权的 GET）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const paths = ['/api/health', ...PROTECTED_GET];
    for (const path of paths) {
      const res = await h.request(path, { cookie });
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control'), path).toBe('no-store');
    }
  });

  it('未知路由 → 404 {error:{code:"NOT_FOUND"}}；统一错误体无堆栈', async () => {
    const h = createHarness();
    // 未登录访问 /api/* 的未知路径：鉴权中间件先行 → 401（不泄露路由是否存在）。
    expect((await h.request('/api/no-such-route')).status).toBe(401);
    const { cookie } = await h.register();
    const res = await h.request('/api/no-such-route', { cookie });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
    expect(JSON.stringify(body)).not.toMatch(/stack|at /i);
    // 错误响应不缓存用户私有数据
    expect(res.headers.get('cache-control')).toBe('no-store');
    // 非 /api 路径：不需要鉴权，直接 404 统一错误体。
    const root = await h.request('/nope');
    expect(root.status).toBe(404);
    expect(ApiErrorSchema.parse(await root.json()).error.code).toBe('NOT_FOUND');
  });
});
