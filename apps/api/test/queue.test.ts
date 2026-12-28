import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  OkResponseSchema,
  QueueAddResponseSchema,
  TodayDTOSchema,
} from '@accounting/contracts';
import type { SqlExecutor } from '@accounting/db';
import { createHarness, SAMPLE_CANDIDATES } from './helpers';

const TODAY = '2026-12-28';

describe('GET /api/queue/today', () => {
  it('200：隐式 ensure 生成今日队列（review 在前、new 在后），返回 TodayDTO', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const { cookie } = await h.register();
    const res = await h.request('/api/queue/today', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const today = TodayDTOSchema.parse(await res.json());
    expect(today.dayKey).toBe(TODAY);
    expect(today.cap).toBe(150);
    expect(today.answeredToday).toBe(0);
    expect(today.serverNow).toBe('2026-12-28T04:00:00.000Z');
    expect(today.pendingCount).toBe(3);
    // 3 条候选全是新题：按 examWeight 降序排（q.acc.001, 002, 003）。
    expect(today.items.map((i) => i.questionId)).toEqual(['q.acc.001', 'q.acc.002', 'q.acc.003']);
    expect(today.items.every((i) => i.origin === 'new' && i.status === 'pending' && i.state === null)).toBe(true);
    expect(new Set(today.items.map((i) => i.queueItemId)).size).toBe(3);
  });

  it('幂等：连续两次 GET today 返回完全相同的 items，且第二次不再写队列', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const { cookie } = await h.register();
    const first = await h.getToday(cookie);
    const insertCallsAfterFirst = h.db.calls.filter((c) => c.tag === 'queue.insert_pending').length;
    const second = await h.getToday(cookie);
    expect(second).toEqual(first);
    const insertCallsAfterSecond = h.db.calls.filter((c) => c.tag === 'queue.insert_pending').length;
    expect(insertCallsAfterSecond).toBe(insertCallsAfterFirst);
    expect(h.db.state.daily_queue_items.filter((d) => d.status === 'pending').length).toBe(3);
  });

  it('无候选：items 为空也可用（pendingCount 0）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const today = TodayDTOSchema.parse(await h.getToday(cookie));
    expect(today.items).toEqual([]);
    expect(today.pendingCount).toBe(0);
  });

  it('401：无 sid', async () => {
    const h = createHarness();
    const res = await h.request('/api/queue/today');
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/queue/add', () => {
  it('200：手动入队（pin/search/mistake）返回 pending 项；重复添加幂等', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const r1 = await h.request('/api/queue/add', { cookie, body: { questionId: 'q.manual.1', origin: 'pin' } });
    expect(r1.status).toBe(200);
    const j1 = QueueAddResponseSchema.parse(await r1.json());
    expect(j1.item.questionId).toBe('q.manual.1');
    expect(j1.item.origin).toBe('pin');
    expect(j1.item.status).toBe('pending');
    expect(j1.item.dayKey).toBe(TODAY);
    expect(j1.item.state).toBeNull();
    expect(j1.item.queueItemId).toMatch(/^[0-9a-f-]{36}$/);

    // 同题再次添加（不同 origin）→ 返回同一 pending 项，origin 不覆盖。
    const r2 = await h.request('/api/queue/add', { cookie, body: { questionId: 'q.manual.1', origin: 'search' } });
    expect(r2.status).toBe(200);
    const j2 = QueueAddResponseSchema.parse(await r2.json());
    expect(j2.item.queueItemId).toBe(j1.item.queueItemId);
    expect(j2.item.origin).toBe('pin');
    expect(h.db.state.daily_queue_items.filter((d) => d.status === 'pending').length).toBe(1);

    // 另一题、另一 origin → 新 pending 项。
    const r3 = await h.request('/api/queue/add', { cookie, body: { questionId: 'q.manual.2', origin: 'mistake' } });
    expect(r3.status).toBe(200);
    const j3 = QueueAddResponseSchema.parse(await r3.json());
    expect(j3.item.origin).toBe('mistake');
    expect(j3.item.queueItemId).not.toBe(j1.item.queueItemId);
  });

  it('在自动 ensure 之后添加已 pending 的候选题 → 复用已有项而非新建', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const { cookie } = await h.register();
    const today = await h.getToday(cookie);
    const existing = today.items.find((i: any) => i.questionId === 'q.acc.002');
    const res = await h.request('/api/queue/add', { cookie, body: { questionId: 'q.acc.002', origin: 'search' } });
    expect(res.status).toBe(200);
    const json = QueueAddResponseSchema.parse(await res.json());
    expect(json.item.queueItemId).toBe(existing.queueItemId);
    expect(json.item.origin).toBe('new');
    expect(h.db.state.daily_queue_items.length).toBe(3);
  });

  it('并发添加同一题（Promise.all）→ 都 200 且只有一条 pending（不 500）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const [a, b] = await Promise.all([
      h.request('/api/queue/add', { cookie, body: { questionId: 'q.race', origin: 'pin' } }),
      h.request('/api/queue/add', { cookie, body: { questionId: 'q.race', origin: 'search' } }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const ja = QueueAddResponseSchema.parse(await a.json());
    const jb = QueueAddResponseSchema.parse(await b.json());
    expect(ja.item.queueItemId).toBe(jb.item.queueItemId);
    expect(h.db.state.daily_queue_items.filter((d) => d.question_id === 'q.race' && d.status === 'pending').length).toBe(1);
  });

  it('dqi_pending_uq 冲突路径：insertPending 返回空（ON CONFLICT DO NOTHING）时重读已有行并 200', async () => {
    // 模拟「检查时无 pending，插入时被并发请求先插入」：insert 实际落库但返回空行。
    const h = createHarness({
      wrapDb: (inner): SqlExecutor => ({
        query: async (text, params) => {
          if (/\/\*\s*queue\.insert_pending\s*\*\//.test(text)) {
            await inner.query(text, params);
            return [];
          }
          return inner.query(text, params);
        },
        transaction: (queries) => inner.transaction(queries),
      }),
    });
    const { cookie } = await h.register();
    const res = await h.request('/api/queue/add', { cookie, body: { questionId: 'q.conflict', origin: 'pin' } });
    expect(res.status).toBe(200);
    const json = QueueAddResponseSchema.parse(await res.json());
    expect(json.item.questionId).toBe('q.conflict');
    expect(json.item.queueItemId).toBe(h.db.state.daily_queue_items[0].id);
    expect(h.db.state.daily_queue_items.length).toBe(1);
  });

  it('400 VALIDATION：非法 origin / 空 questionId；401：无 sid', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    for (const body of [
      { questionId: 'q1', origin: 'new' },
      { questionId: 'q1', origin: 'review' },
      { questionId: '', origin: 'pin' },
      { origin: 'pin' },
      {},
    ]) {
      const res = await h.request('/api/queue/add', { cookie, body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
    const unauth = await h.request('/api/queue/add', { body: { questionId: 'q1', origin: 'pin' } });
    expect(unauth.status).toBe(401);
  });
});

describe('POST /api/queue/skip', () => {
  it('200：pending → skipped；再次 skip 404；同题可重新入队（部分唯一索引只约束 pending）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const item = await h.addPending(cookie, 'q.skip.1');

    const r1 = await h.request('/api/queue/skip', { cookie, body: { queueItemId: item.queueItemId } });
    expect(r1.status).toBe(200);
    expect(OkResponseSchema.parse(await r1.json())).toEqual({ ok: true });
    const row = h.db.state.daily_queue_items[0];
    expect(row.status).toBe('skipped');
    expect(row.skipped_at).toBe('2026-12-28T04:00:00.000Z');
    expect(h.db.state.review_logs.length).toBe(0);

    const r2 = await h.request('/api/queue/skip', { cookie, body: { queueItemId: item.queueItemId } });
    expect(r2.status).toBe(404);

    // 重新入队：产生新的 pending 行。
    const again = await h.addPending(cookie, 'q.skip.1');
    expect(again.queueItemId).not.toBe(item.queueItemId);
    const pending = h.db.state.daily_queue_items.filter((d) => d.status === 'pending');
    expect(pending.length).toBe(1);
    expect(pending[0].question_id).toBe('q.skip.1');
  });

  it('404：非 uuid / 不存在 / 属于其他用户（不泄露存在性）', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    const item = await h.addPending(a.cookie, 'q.skip.a');

    const nonUuid = await h.request('/api/queue/skip', { cookie: a.cookie, body: { queueItemId: 'nope' } });
    expect(nonUuid.status).toBe(404);
    const missing = await h.request('/api/queue/skip', {
      cookie: a.cookie,
      body: { queueItemId: '11111111-1111-4111-8111-111111111111' },
    });
    expect(missing.status).toBe(404);
    const other = await h.request('/api/queue/skip', { cookie: b.cookie, body: { queueItemId: item.queueItemId } });
    expect(other.status).toBe(404);
    expect(ApiErrorSchema.parse(await other.json()).error.code).toBe('NOT_FOUND');
    // A 的项仍是 pending。
    expect(h.db.state.daily_queue_items[0].status).toBe('pending');
  });

  it('400 VALIDATION：缺 queueItemId；401：无 sid', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const bad = await h.request('/api/queue/skip', { cookie, body: {} });
    expect(bad.status).toBe(400);
    const unauth = await h.request('/api/queue/skip', { body: { queueItemId: 'x' } });
    expect(unauth.status).toBe(401);
  });
});

describe('POST /api/queue/serve', () => {
  it('200：记录 impression 曝光事件（feed_events）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const item = await h.addPending(cookie, 'q.serve.1');
    const res = await h.request('/api/queue/serve', {
      cookie,
      body: { queueItemId: item.queueItemId, servedAt: '2026-12-28T04:00:00.000Z' },
    });
    expect(res.status).toBe(200);
    expect(OkResponseSchema.parse(await res.json())).toEqual({ ok: true });
    expect(h.db.state.feed_events.length).toBe(1);
    const ev = h.db.state.feed_events[0];
    expect(ev.event_type).toBe('impression');
    expect(ev.question_id).toBe('q.serve.1');
    expect(ev.queue_item_id).toBe(item.queueItemId);
    expect(ev.user_id).toBe(h.db.state.users[0].id);
    expect(ev.day_key).toBe(TODAY);
  });

  it('404：他人的队列项 / 不存在 / 非 uuid；400：缺参数；401：无 sid', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    const item = await h.addPending(a.cookie, 'q.serve.a');
    const other = await h.request('/api/queue/serve', { cookie: b.cookie, body: { queueItemId: item.queueItemId } });
    expect(other.status).toBe(404);
    expect(h.db.state.feed_events.length).toBe(0);

    const missing = await h.request('/api/queue/serve', {
      cookie: a.cookie,
      body: { queueItemId: '11111111-1111-4111-8111-111111111111' },
    });
    expect(missing.status).toBe(404);
    const nonUuid = await h.request('/api/queue/serve', { cookie: a.cookie, body: { queueItemId: 'abc' } });
    expect(nonUuid.status).toBe(404);
    const bad = await h.request('/api/queue/serve', { cookie: a.cookie, body: {} });
    expect(bad.status).toBe(400);
    const unauth = await h.request('/api/queue/serve', { body: { queueItemId: item.queueItemId } });
    expect(unauth.status).toBe(401);
  });
});
