import { describe, expect, it } from 'vitest';
import {
  ForgetMarkResponseSchema,
  ForgetRevertResponseSchema,
  ForgettingItemSchema,
  InsightsOverviewResponseSchema,
  InsightsForgettingResponseSchema,
} from '@accounting/contracts';
import { createHarness, createTestDirectory, SAMPLE_CANDIDATES, TEST_NOW } from './helpers';

const setup = () =>
  createHarness({ candidates: SAMPLE_CANDIDATES, directory: createTestDirectory() });

const FORGOT_NOW_ISO = TEST_NOW.toISOString(); // 2026-12-28T04:00:00.000Z
const FUZZY_NEXT_DUE_ISO = '2026-12-28T16:00:00.000Z'; // 2026-12-29 00:00 Asia/Shanghai

describe('v2 复盘：GET /api/insights/overview', () => {
  it('未登录 → 401 UNAUTHORIZED；query 越界 → 400 VALIDATION', async () => {
    const h = setup();
    const unauth = await h.request('/api/insights/overview');
    expect(unauth.status).toBe(401);
    expect((await h.readJson(unauth)).error.code).toBe('UNAUTHORIZED');

    const { cookie } = await h.register();
    for (const qs of ['days=3', 'days=91', 'days=abc']) {
      const res = await h.request(`/api/insights/overview?${qs}`, { cookie });
      expect(res.status).toBe(400);
      expect((await h.readJson(res)).error.code).toBe('VALIDATION');
    }
  });

  it('未学过：全 0 + 空列表，daily/dueForecast 按 days 从最早到今天补零', async () => {
    const h = setup();
    const { cookie } = await h.register();
    const res = await h.request('/api/insights/overview', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = InsightsOverviewResponseSchema.parse(await h.readJson(res));
    expect(body.dayKey).toBe('2026-12-28');
    expect(body.streakDays).toBe(0);
    expect(body.learnedKpCount).toBe(0);
    expect(body.reviewedToday).toBe(0);
    expect(body.daily).toHaveLength(30);
    expect(body.daily[0]).toEqual({ dayKey: '2026-11-29', reviews: 0, correct: 0, studyMs: 0 });
    expect(body.daily[29]).toEqual({ dayKey: '2026-12-28', reviews: 0, correct: 0, studyMs: 0 });
    expect(body.recent).toEqual([]);
    expect(body.dueForecast).toHaveLength(30);
    expect(body.dueForecast[0]).toEqual({ dayKey: '2026-12-28', count: 0 });
    expect(body.dueForecast[29].dayKey).toBe('2027-01-26');
  });

  it('学过题后：learnedKpCount / recent / daily / dueForecast 正确', async () => {
    const h = setup();
    const { cookie } = await h.register();
    expect((await h.review(cookie, { questionId: 'q.acc.001', rating: 3, correct: true })).status).toBe(200);
    expect(
      (await h.review(cookie, { questionId: 'q.acc.002', rating: 1, correct: false })).status,
    ).toBe(200);

    const res = await h.request('/api/insights/overview?days=7', { cookie });
    expect(res.status).toBe(200);
    const body = InsightsOverviewResponseSchema.parse(await h.readJson(res));
    expect(body.dayKey).toBe('2026-12-28');
    expect(body.learnedKpCount).toBe(2);
    expect(body.reviewedToday).toBe(2);
    expect(body.streakDays).toBe(1);
    expect(body.daily).toHaveLength(7);
    expect(body.daily[0].dayKey).toBe('2026-12-22');
    expect(body.daily[6]).toEqual({ dayKey: '2026-12-28', reviews: 2, correct: 1, studyMs: 0 });

    expect(body.recent).toHaveLength(2);
    expect(body.recent.map((r) => r.kpId).sort()).toEqual(['kp.acc.1', 'kp.acc.2']);
    const kp1 = body.recent.find((r) => r.kpId === 'kp.acc.1');
    expect(kp1).toBeDefined();
    expect(kp1?.title).toBe('会计基本假设');
    expect(kp1?.subject).toBe('accounting');
    expect(kp1?.lastReviewedAt).toBe(FORGOT_NOW_ISO);
    expect(kp1?.stability).toBeGreaterThan(0);
    expect(kp1?.retrievability).toBeGreaterThan(0);
    expect(kp1?.retrievability).toBeLessThanOrEqual(1);

    expect(body.dueForecast).toHaveLength(7);
    const total = body.dueForecast.reduce((sum, d) => sum + d.count, 0);
    expect(total).toBeGreaterThanOrEqual(1);
  });

  it('没有 kpIds 映射的题目不计入 learnedKpCount（仍计入 reviewedToday）', async () => {
    const h = setup();
    const { cookie } = await h.register();
    expect((await h.review(cookie, { questionId: 'q.unknown.999', rating: 3 })).status).toBe(200);
    const body = InsightsOverviewResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/overview', { cookie })),
    );
    expect(body.learnedKpCount).toBe(0);
    expect(body.recent).toEqual([]);
    expect(body.reviewedToday).toBe(1);
  });
});

describe('v2 复盘：GET /api/insights/forgetting', () => {
  it('未登录 → 401；limit 越界 → 400 VALIDATION', async () => {
    const h = setup();
    const unauth = await h.request('/api/insights/forgetting');
    expect(unauth.status).toBe(401);
    const { cookie } = await h.register();
    for (const qs of ['limit=0', 'limit=101', 'days=3']) {
      const res = await h.request(`/api/insights/forgetting?${qs}`, { cookie });
      expect(res.status).toBe(400);
      expect((await h.readJson(res)).error.code).toBe('VALIDATION');
    }
  });

  it('items 带 KP 稳定度/可提取率/关联题目数/series（days+1 点）/marks 空', async () => {
    const h = setup();
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.acc.001', rating: 3 });
    await h.review(cookie, { questionId: 'q.acc.004', rating: 3 }); // 同属 kp.acc.1
    await h.review(cookie, { questionId: 'q.acc.002', rating: 2 });

    const res = await h.request('/api/insights/forgetting?days=10&limit=10', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = InsightsForgettingResponseSchema.parse(await h.readJson(res));
    expect(body.dayKey).toBe('2026-12-28');
    expect(body.items).toHaveLength(2);

    const kp1 = body.items.find((i) => i.kpId === 'kp.acc.1');
    expect(kp1).toBeDefined();
    const parsed = ForgettingItemSchema.parse(kp1);
    expect(parsed.title).toBe('会计基本假设');
    expect(parsed.subject).toBe('accounting');
    expect(parsed.learned).toBe(true);
    expect(parsed.questionCount).toBe(2);
    expect(parsed.marks).toEqual([]);
    expect(parsed.lastReviewAt).toBe(FORGOT_NOW_ISO);
    expect(parsed.nextDueAt).not.toBeNull();
    expect(parsed.stability).toBeGreaterThan(0);
    expect(parsed.series).toHaveLength(11);
    expect(parsed.series[0].day).toBe(0);
    expect(parsed.series[10].day).toBe(10);
    expect(parsed.series[0].retention).toBeGreaterThan(0);
    expect(parsed.series[10].retention).toBeLessThanOrEqual(parsed.series[0].retention);

    // 默认 days=30 → series 31 点；limit=1 截断
    const limited = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting?limit=1', { cookie })),
    );
    expect(limited.items).toHaveLength(1);
    expect(limited.items[0].series).toHaveLength(31);
  });
});

describe('v2 复盘：POST /api/insights/forget + DELETE 撤销', () => {
  it('forgot：稳定度下降、lapses+1、nextDueAt=now、写 forget_events（adjustments 快照）', async () => {
    const h = setup();
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.acc.001', rating: 3 });
    await h.review(cookie, { questionId: 'q.acc.004', rating: 3 });

    const stateBefore = h.db.state.question_state.find((r) => r.question_id === 'q.acc.001') as
      | Record<string, unknown>
      | undefined;
    expect(stateBefore).toBeDefined();
    const stabBefore = Number(stateBefore?.stability);
    const lapsesBefore = Number(stateBefore?.lapses);
    const dueBefore = new Date(stateBefore?.next_due_at as string).toISOString();

    const res = await h.request('/api/insights/forget', {
      cookie,
      body: { kpId: 'kp.acc.1', kind: 'forgot' },
    });
    expect(res.status).toBe(200);
    const body = ForgetMarkResponseSchema.parse(await h.readJson(res));
    expect(body.kpId).toBe('kp.acc.1');
    expect(body.adjustedQuestions).toBe(2);
    expect(body.eventId).toBeTruthy();
    expect(body.nextDueAt).toBe(FORGOT_NOW_ISO);
    expect(body.stability).toBeLessThan(stabBefore);
    expect(body.retrievability).toBeGreaterThanOrEqual(0);
    expect(body.retrievability).toBeLessThanOrEqual(1);

    const expectedStability = Math.max(0.2, stabBefore * 0.35);
    for (const qid of ['q.acc.001', 'q.acc.004']) {
      const row = h.db.state.question_state.find((r) => r.question_id === qid) as
        | Record<string, unknown>
        | undefined;
      expect(row).toBeDefined();
      expect(Number(row?.lapses)).toBe(lapsesBefore + 1);
      expect(Number(row?.stability)).toBeCloseTo(expectedStability, 5);
      expect(new Date(String(row?.next_due_at)).toISOString()).toBe(FORGOT_NOW_ISO);
      // 非 kp.acc.1 的题不受影响（q.acc.002 未刷）
    }
    expect(h.db.state.question_state).toHaveLength(2);

    expect(h.db.state.forget_events).toHaveLength(1);
    const ev = h.db.state.forget_events[0] as Record<string, unknown>;
    expect(ev.kind).toBe('forgot');
    expect(ev.kp_id).toBe('kp.acc.1');
    expect(ev.revoked_at ?? null).toBeNull();
    const adjustments = ev.adjustments as Array<Record<string, unknown>>;
    expect(adjustments).toHaveLength(2);
    expect(adjustments[0].questionId).toBe('q.acc.001');
    expect(Number(adjustments[0].stabilityBefore)).toBeCloseTo(stabBefore, 5);
    expect(Number(adjustments[0].stabilityAfter)).toBeCloseTo(expectedStability, 5);
    expect(adjustments[0].nextDueBefore).toBe(dueBefore);
    expect(adjustments[0].nextDueAfter).toBe(FORGOT_NOW_ISO);
    expect(Number(adjustments[0].lapsesBefore)).toBe(lapsesBefore);
    expect(Number(adjustments[0].lapsesAfter)).toBe(lapsesBefore + 1);

    // GET forgetting 看到标记
    const list = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting', { cookie })),
    );
    const kp1 = list.items.find((i) => i.kpId === 'kp.acc.1');
    expect(kp1?.marks).toHaveLength(1);
    expect(kp1?.marks[0]).toEqual({ kind: 'forgot', at: FORGOT_NOW_ISO, eventId: body.eventId });
    expect(kp1?.nextDueAt).toBe(FORGOT_NOW_ISO);
    expect(kp1?.series[0].retention).toBeGreaterThan(0);
  });

  it('fuzzy：nextDueAt=次日北京 0 点；未学/无该 KP → 422 NO_LEARNING；非法 body → 400；未登录 → 401', async () => {
    const h = setup();
    const { cookie } = await h.register();
    // 未学任何题
    const none = await h.request('/api/insights/forget', {
      cookie,
      body: { kpId: 'kp.acc.1', kind: 'forgot' },
    });
    expect(none.status).toBe(422);
    expect((await h.readJson(none)).error.code).toBe('NO_LEARNING');

    // 只学了 kp.acc.2
    await h.review(cookie, { questionId: 'q.acc.002', rating: 3 });
    const other = await h.request('/api/insights/forget', {
      cookie,
      body: { kpId: 'kp.acc.1', kind: 'forgot' },
    });
    expect(other.status).toBe(422);
    const unknownKp = await h.request('/api/insights/forget', {
      cookie,
      body: { kpId: 'kp.unknown', kind: 'forgot' },
    });
    expect(unknownKp.status).toBe(422);
    expect(h.db.state.forget_events).toHaveLength(0);

    const res = await h.request('/api/insights/forget', {
      cookie,
      body: { kpId: 'kp.acc.2', kind: 'fuzzy' },
    });
    expect(res.status).toBe(200);
    const body = ForgetMarkResponseSchema.parse(await h.readJson(res));
    expect(body.adjustedQuestions).toBe(1);
    expect(body.nextDueAt).toBe(FUZZY_NEXT_DUE_ISO);

    for (const bad of [{ kpId: 'kp.acc.2', kind: 'nope' }, { kpId: '', kind: 'forgot' }, { kind: 'forgot' }]) {
      const r = await h.request('/api/insights/forget', { cookie, body: bad });
      expect(r.status).toBe(400);
      expect((await h.readJson(r)).error.code).toBe('VALIDATION');
    }
    const unauth = await h.request('/api/insights/forget', { body: { kpId: 'kp.acc.2', kind: 'fuzzy' } });
    expect(unauth.status).toBe(401);
  });

  it('DELETE 撤销：按快照恢复 question_state、写 revoked_at、marks 清空；重复撤销/未知 → 404', async () => {
    const h = setup();
    const { cookie } = await h.register();
    await h.review(cookie, { questionId: 'q.acc.001', rating: 3 });
    await h.review(cookie, { questionId: 'q.acc.004', rating: 3 });

    const before = h.db.state.question_state.find((r) => r.question_id === 'q.acc.004') as Record<string, unknown>;
    const stabBefore = Number(before.stability);
    const lapsesBefore = Number(before.lapses);
    const dueBefore = new Date(String(before.next_due_at)).toISOString();

    const mark = ForgetMarkResponseSchema.parse(
      await h.readJson(
        await h.request('/api/insights/forget', { cookie, body: { kpId: 'kp.acc.1', kind: 'forgot' } }),
      ),
    );

    const del = await h.request(`/api/insights/forget/${mark.eventId}`, { method: 'DELETE', cookie });
    expect(del.status).toBe(200);
    expect(ForgetRevertResponseSchema.parse(await h.readJson(del))).toEqual({ ok: true });

    for (const qid of ['q.acc.001', 'q.acc.004']) {
      const row = h.db.state.question_state.find((r) => r.question_id === qid) as Record<string, unknown>;
      expect(Number(row.stability)).toBeCloseTo(stabBefore, 5);
      expect(Number(row.lapses)).toBe(lapsesBefore);
      expect(new Date(String(row.next_due_at)).toISOString()).toBe(dueBefore);
    }
    expect((h.db.state.forget_events[0] as Record<string, unknown>).revoked_at).not.toBeNull();

    const list = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting', { cookie })),
    );
    expect(list.items.find((i) => i.kpId === 'kp.acc.1')?.marks).toEqual([]);
    expect(list.items.find((i) => i.kpId === 'kp.acc.1')?.nextDueAt).toBe(dueBefore);

    // 重复撤销 / 不存在的 uuid / 非 uuid → 404 NOT_FOUND
    for (const id of [mark.eventId, '00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
      const again = await h.request(`/api/insights/forget/${id}`, { method: 'DELETE', cookie });
      expect(again.status).toBe(404);
      expect((await h.readJson(again)).error.code).toBe('NOT_FOUND');
    }
    const unauth = await h.request(`/api/insights/forget/${mark.eventId}`, { method: 'DELETE' });
    expect(unauth.status).toBe(401);
  });

  it('用户隔离：A/B 的遗忘列表互不可见；B 撤销 A 的事件 → 404 且 A 的事件保持未撤销', async () => {
    const h = setup();
    const a = await h.register('a@example.com');
    const b = await h.register('b@example.com');
    await h.review(a.cookie, { questionId: 'q.acc.001', rating: 3 });
    await h.review(b.cookie, { questionId: 'q.acc.002', rating: 3 });

    const mark = ForgetMarkResponseSchema.parse(
      await h.readJson(
        await h.request('/api/insights/forget', { cookie: a.cookie, body: { kpId: 'kp.acc.1', kind: 'forgot' } }),
      ),
    );
    expect(mark.adjustedQuestions).toBe(1);

    const listA = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting', { cookie: a.cookie })),
    );
    const listB = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting', { cookie: b.cookie })),
    );
    expect(listA.items.map((i) => i.kpId)).toEqual(['kp.acc.1']);
    expect(listB.items.map((i) => i.kpId)).toEqual(['kp.acc.2']);
    expect(listB.items[0].marks).toEqual([]);

    const ovB = InsightsOverviewResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/overview', { cookie: b.cookie })),
    );
    expect(ovB.learnedKpCount).toBe(1);
    expect(ovB.reviewedToday).toBe(1);

    const steal = await h.request(`/api/insights/forget/${mark.eventId}`, {
      method: 'DELETE',
      cookie: b.cookie,
    });
    expect(steal.status).toBe(404);
    expect((h.db.state.forget_events[0] as Record<string, unknown>).revoked_at ?? null).toBeNull();
    // A 的事件未被 B 撤销 → A 的 marks 仍在
    const listA2 = InsightsForgettingResponseSchema.parse(
      await h.readJson(await h.request('/api/insights/forgetting', { cookie: a.cookie })),
    );
    expect(listA2.items[0].marks).toHaveLength(1);
  });
});
