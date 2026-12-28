import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  MistakesResponseSchema,
  QuestionStatsResponseSchema,
  RecentSearchesResponseSchema,
  StatsTodaySchema,
  StatsWeekSchema,
} from '@accounting/contracts';
import { createHarness } from './helpers';

describe('GET /api/stats/today', () => {
  it('新用户：全 0（dayKey 按 Asia/Shanghai，cap 取 settings.dailyCap），Cache-Control: no-store', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const res = await h.request('/api/stats/today', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = StatsTodaySchema.parse(await res.json());
    expect(body).toEqual({
      dayKey: '2026-12-28',
      activeMs: 0,
      questionMs: 0,
      answered: 0,
      correct: 0,
      cap: 150,
      streakDays: 0,
    });
  });

  it('学习心跳 activeMs + 作答 questionMs/answered/correct 累加；连续两日作答 → streakDays 2', async () => {
    const h = createHarness({ now: '2026-12-27T04:00:00.000Z' });
    const { cookie } = await h.register();
    // 12-27 作答一题（correct）
    expect(
      (await h.review(cookie, { questionId: 'q.d1', rating: 3, correct: true, elapsedMs: 40000 })).status,
    ).toBe(200);

    h.setNow('2026-12-28T04:00:00.000Z');
    // 学习会话：开始 → 心跳 90s → 结束
    const startRes = await h.request('/api/study/session', { cookie, method: 'POST' });
    expect(startRes.status).toBe(200);
    const { sessionId } = (await startRes.json()) as any;
    // 心跳 delta 每次 clamp 到 ≤60000：两次 30000 + 20000 累加为 50000。
    const hb1 = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId, activeMsDelta: 30000, visible: true },
    });
    expect(hb1.status).toBe(200);
    const hb2 = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId, activeMsDelta: 20000, visible: true },
    });
    expect(hb2.status).toBe(200);
    const end = await h.request('/api/study/session/end', {
      cookie,
      body: { sessionId, activeMs: 50000 },
    });
    expect(end.status).toBe(200);

    // 12-28：一错一对
    expect(
      (await h.review(cookie, { questionId: 'q.d2', rating: 1, correct: false, elapsedMs: 5000 })).status,
    ).toBe(200);
    expect(
      (await h.review(cookie, { questionId: 'q.d3', rating: 4, correct: true, elapsedMs: 7000 })).status,
    ).toBe(200);

    const res = await h.request('/api/stats/today', { cookie });
    const body = StatsTodaySchema.parse(await res.json());
    expect(body).toEqual({
      dayKey: '2026-12-28',
      activeMs: 50000,
      questionMs: 12000,
      answered: 2,
      correct: 1,
      cap: 150,
      streakDays: 2,
    });
  });

  it('今日未学但昨日有作答：streakDays 从昨日开始数（不清零）', async () => {
    const h = createHarness({ now: '2026-12-27T04:00:00.000Z' });
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.y1', rating: 3, correct: true, elapsedMs: 1000 });
    h.setNow('2026-12-28T04:00:00.000Z');
    const body = StatsTodaySchema.parse(await (await h.request('/api/stats/today', { cookie })).json());
    expect(body.answered).toBe(0);
    expect(body.streakDays).toBe(1);
  });

  it('401 未登录；用户隔离：B 看不到 A 的统计', async () => {
    const h = createHarness();
    expect((await h.request('/api/stats/today')).status).toBe(401);
    const a = await h.register();
    const b = await h.register();
    await h.review(a.cookie, { questionId: 'q.iso', rating: 3, correct: true, elapsedMs: 1000 });
    const bodyB = StatsTodaySchema.parse(await (await h.request('/api/stats/today', { cookie: b.cookie })).json());
    expect(bodyB.answered).toBe(0);
    expect(bodyB.questionMs).toBe(0);
    expect(bodyB.streakDays).toBe(0);
  });
});

describe('GET /api/stats/week', () => {
  it('ISO 周（周一 2026-12-28 ~ 周日 2027-01-03）：7 天补 0，当日数据进 days[0]，totals 求和', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.w1', rating: 3, correct: true, elapsedMs: 3000 });
    await h.review(cookie, { questionId: 'q.w2', rating: 1, correct: false, elapsedMs: 2000 });
    const res = await h.request('/api/stats/week', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = StatsWeekSchema.parse(await res.json());
    expect(body.fromDayKey).toBe('2026-12-28');
    expect(body.toDayKey).toBe('2027-01-03');
    expect(body.days.length).toBe(7);
    expect(body.days[0]).toEqual({
      dayKey: '2026-12-28',
      activeMs: 0,
      questionMs: 5000,
      answered: 2,
      correct: 1,
    });
    expect(body.days[1]).toEqual({
      dayKey: '2026-12-29',
      activeMs: 0,
      questionMs: 0,
      answered: 0,
      correct: 0,
    });
    expect(body.totals).toEqual({ activeMs: 0, questionMs: 5000, answered: 2, correct: 1 });
    // 日界按 Asia/Shanghai：2026-12-27T16:05:00Z = 上海 12-28 00:05。
    const h2 = createHarness({ now: '2026-12-27T16:05:00.000Z' });
    const u2 = await h2.register();
    await h2.review(u2.cookie, { questionId: 'q.tz', rating: 3, correct: true, elapsedMs: 1000 });
    const body2 = StatsWeekSchema.parse(await (await h2.request('/api/stats/week', { cookie: u2.cookie })).json());
    expect(body2.fromDayKey).toBe('2026-12-28');
    expect(body2.days[0].answered).toBe(1);
  });

  it('401', async () => {
    const h = createHarness();
    expect((await h.request('/api/stats/week')).status).toBe(401);
  });
});

describe('GET /api/stats/questions 与 GET /api/mistakes', () => {
  it('逐题统计：attempts/wrong/errorRate/lastWrongAt；无作答返回 []', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const empty = await h.request('/api/stats/questions', { cookie });
    expect(empty.status).toBe(200);
    expect(QuestionStatsResponseSchema.parse(await empty.json())).toEqual([]);

    await h.review(cookie, { questionId: 'q.q2', rating: 3, correct: true, elapsedMs: 1000 });
    await h.review(cookie, { questionId: 'q.q1', rating: 1, correct: false, elapsedMs: 2000 });
    const res = await h.request('/api/stats/questions', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const list = QuestionStatsResponseSchema.parse(await res.json());
    expect(list).toEqual([
      { questionId: 'q.q1', attempts: 1, wrong: 1, errorRate: 1, lastWrongAt: '2026-12-28T04:00:00.000Z' },
      { questionId: 'q.q2', attempts: 1, wrong: 0, errorRate: 0, lastWrongAt: null },
    ]);
  });

  it('错题本：仅 rating=1 的题（wrongCount / lastWrongAt），不含只答对的题', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.m1', rating: 1, correct: false, elapsedMs: 1000 });
    await h.review(cookie, { questionId: 'q.m2', rating: 3, correct: true, elapsedMs: 1000 });
    const res = await h.request('/api/mistakes', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const list = MistakesResponseSchema.parse(await res.json());
    expect(list).toEqual([
      { questionId: 'q.m1', wrongCount: 1, lastWrongAt: '2026-12-28T04:00:00.000Z' },
    ]);
  });

  it('用户隔离：B 的错题/逐题统计为空；401 未登录', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    await h.review(a.cookie, { questionId: 'q.mx', rating: 1, correct: false, elapsedMs: 1000 });
    expect(MistakesResponseSchema.parse(await (await h.request('/api/mistakes', { cookie: b.cookie })).json())).toEqual([]);
    expect(
      QuestionStatsResponseSchema.parse(await (await h.request('/api/stats/questions', { cookie: b.cookie })).json()),
    ).toEqual([]);
    expect((await h.request('/api/mistakes')).status).toBe(401);
    expect((await h.request('/api/stats/questions')).status).toBe(401);
  });
});

describe('POST /api/search/log 与 GET /api/search/recent', () => {
  it('记录搜索：trim + 折叠空白 + 小写归一化；同一 normalized ≥2 次才出现在 recent', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const first = await h.request('/api/search/log', {
      cookie,
      body: { query: '  增值税   发票 ' },
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true });

    const row = h.db.state.search_logs[0];
    expect(row).toMatchObject({
      query: '增值税   发票',
      normalized: '增值税 发票',
      day_key: '2026-12-28',
      created_at: '2026-12-28T04:00:00.000Z',
    });

    // 只出现 1 次：recent 为空。
    const recent0 = RecentSearchesResponseSchema.parse(
      await (await h.request('/api/search/recent', { cookie })).json(),
    );
    expect(recent0).toEqual([]);

    // 1 分钟后用大小写/空白不同但 normalized 相同的写法再搜一次。
    h.setNow('2026-12-28T04:01:00.000Z');
    const second = await h.request('/api/search/log', { cookie, body: { query: 'VAT Invoice' } });
    expect(second.status).toBe(200);
    h.setNow('2026-12-28T04:02:00.000Z');
    const third = await h.request('/api/search/log', { cookie, body: { query: 'vat   invoice' } });
    expect(third.status).toBe(200);
    // 后两条 normalized 都是 'vat invoice' → 计数 2，展示最近一次的原 query；'增值税 发票' 仍只有 1 次。
    const recent = await h.request('/api/search/recent', { cookie });
    expect(recent.status).toBe(200);
    expect(recent.headers.get('cache-control')).toBe('no-store');
    const list = RecentSearchesResponseSchema.parse(await recent.json());
    expect(list).toEqual([
      { query: 'vat   invoice', count: 2, lastAt: '2026-12-28T04:02:00.000Z' },
    ]);
  });

  it('recent 只统计近 30 天；limit 生效', async () => {
    const h = createHarness({ now: '2026-11-20T04:00:00.000Z' });
    const reg = await h.register();
    await h.request('/api/search/log', { cookie: reg.cookie, body: { query: 'old query' } });
    h.setNow('2026-11-21T04:00:00.000Z');
    await h.request('/api/search/log', { cookie: reg.cookie, body: { query: 'old query' } });

    // 30 天后旧 sid 已过期：重新登录拿新 cookie，再搜今天的新词。
    h.setNow('2026-12-28T04:00:00.000Z');
    expect((await h.request('/api/search/recent', { cookie: reg.cookie })).status).toBe(401);
    const relogin = await h.login(reg.email);
    const cookie = relogin.cookie;
    await h.request('/api/search/log', { cookie, body: { query: 'new query' } });
    await h.request('/api/search/log', { cookie, body: { query: 'new query' } });

    const list = RecentSearchesResponseSchema.parse(
      await (await h.request('/api/search/recent', { cookie })).json(),
    );
    expect(list.map((x) => x.query)).toEqual(['new query']);
    expect(list[0].count).toBe(2);

    const limited = RecentSearchesResponseSchema.parse(
      await (await h.request('/api/search/recent?limit=1', { cookie })).json(),
    );
    expect(limited.length).toBe(1);
  });

  it('400：query 空串/纯空白/超过 100 字/缺失；401 未登录；用户隔离', async () => {
    const h = createHarness();
    const a = await h.register();
    for (const body of [{}, { query: '' }, { query: '   ' }, { query: 'x'.repeat(101) }, { query: 123 }]) {
      const res = await h.request('/api/search/log', { cookie: a.cookie, body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
    expect((await h.request('/api/search/log', { method: 'POST', body: { query: 'x' } })).status).toBe(401);
    expect((await h.request('/api/search/recent')).status).toBe(401);

    await h.request('/api/search/log', { cookie: a.cookie, body: { query: 'only a' } });
    await h.request('/api/search/log', { cookie: a.cookie, body: { query: 'only a' } });
    const b = await h.register();
    const listB = RecentSearchesResponseSchema.parse(
      await (await h.request('/api/search/recent', { cookie: b.cookie })).json(),
    );
    expect(listB).toEqual([]);
  });
});
