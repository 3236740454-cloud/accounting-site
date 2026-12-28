import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  CardStateDTOSchema,
  ReviewResponseSchema,
} from '@accounting/contracts';
import { createHarness } from './helpers';

const TODAY = '2026-12-28';

async function setup(questionId = 'q.rev.1') {
  const h = createHarness();
  const reg = await h.register();
  const item = await h.addPending(reg.cookie, questionId);
  return { h, cookie: reg.cookie, item, questionId };
}

function baseBody(questionId: string, queueItemId: string | null, key: string, extra: Record<string, unknown> = {}) {
  return { questionId, queueItemId, rating: 3, correct: true, elapsedMs: 41200, idempotencyKey: key, ...extra };
}

describe('POST /api/review（FSRS 结算）', () => {
  it('正常：200 → 写 review_log、upsert question_state、queue item done、upsert study_time_daily', async () => {
    const { h, cookie, item } = await setup();
    const res = await h.review(cookie, {
      questionId: 'q.rev.1',
      queueItemId: item.queueItemId,
      rating: 3,
      correct: true,
      elapsedMs: 41200,
      idempotencyKey: 'key-1',
    });
    expect(res.status).toBe(200);
    const body = ReviewResponseSchema.parse(await res.json());
    expect(body.ok).toBe(true);
    expect(body.replayed).toBe(false);
    expect(CardStateDTOSchema.parse(body.state).reps).toBe(1);
    expect(body.nextDueAt).toBe(body.state.nextDueAt);
    expect(body.today).toEqual({ dayKey: TODAY, answered: 1, cap: 150 });

    // ① review_logs 仅追加一条
    const logs = h.db.state.review_logs;
    expect(logs.length).toBe(1);
    expect(logs[0]).toMatchObject({
      question_id: 'q.rev.1',
      queue_item_id: item.queueItemId,
      rating: 3,
      correct: true,
      elapsed_ms: 41200,
      day_key: TODAY,
      reviewed_at: '2026-12-28T04:00:00.000Z',
      idempotency_key: 'key-1',
      state_before: null,
    });
    expect((logs[0].state_after as any).reps).toBe(1);
    expect((logs[0].result as any).today).toEqual({ dayKey: TODAY, answered: 1, cap: 150 });

    // ② question_state upsert
    const qs = h.db.state.question_state;
    expect(qs.length).toBe(1);
    expect(qs[0]).toMatchObject({ user_id: logs[0].user_id, question_id: 'q.rev.1', reps: 1 });
    expect((qs[0] as any).next_due_at).toBe(body.nextDueAt);

    // ③ queue item → done
    const q = h.db.state.daily_queue_items[0];
    expect(q.status).toBe('done');
    expect(q.done_at).toBe('2026-12-28T04:00:00.000Z');

    // ④ study_time_daily 累加
    const daily = h.db.state.study_time_daily[0];
    expect(daily.question_ms).toBe(41200);
    expect(daily.questions_answered).toBe(1);
    expect(daily.questions_correct).toBe(1);
  });

  it('重复 idempotencyKey：200 replayed:true，响应与首次一致，不再写库', async () => {
    const { h, cookie, item } = await setup();
    const body = baseBody('q.rev.1', item.queueItemId, 'key-replay');
    const first = await h.review(cookie, body);
    expect(first.status).toBe(200);
    const firstJson = ReviewResponseSchema.parse(await first.json());
    const callsAfterFirst = h.db.calls.length;

    const second = await h.review(cookie, body);
    expect(second.status).toBe(200);
    const secondJson = ReviewResponseSchema.parse(await second.json());
    expect(secondJson.replayed).toBe(true);
    expect({ ...secondJson, replayed: false }).toEqual(firstJson);
    expect(h.db.state.review_logs.length).toBe(1);
    expect(h.db.state.study_time_daily[0].question_ms).toBe(41200);
    expect(h.db.state.question_state[0].reps).toBe(1);
    // 第二次只读了幂等记录，没有进入写入事务。
    const newCalls = h.db.calls.slice(callsAfterFirst);
    expect(newCalls.some((c) => c.tag === 'review.commit')).toBe(false);
  });

  it('rating 越界：0/5/2.5/"3"/缺失 → 400 VALIDATION，不写任何库', async () => {
    const { h, cookie, item } = await setup();
    for (const rating of [0, 5, 2.5, '3', -1, undefined]) {
      const res = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, `k-${String(rating)}`, { rating }));
      expect(res.status).toBe(400);
      const err = ApiErrorSchema.parse(await res.json());
      expect(err.error.code).toBe('VALIDATION');
      expect(Array.isArray((err.error.details as any).issues)).toBe(true);
    }
    expect(h.db.state.review_logs.length).toBe(0);
    expect(h.db.state.daily_queue_items[0].status).toBe('pending');
    expect(h.db.state.question_state.length).toBe(0);
  });

  it('elapsedMs 越界：负数/小数 → 400；>600000 → clamp 到 600000；<300 → clamp 到 300', async () => {
    const { h, cookie, item } = await setup();
    for (const elapsedMs of [-1, 12.5, '1000', undefined]) {
      const res = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, `e-${String(elapsedMs)}`, { elapsedMs }));
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }

    const huge = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'k-huge', { elapsedMs: 9_999_999 }));
    expect(huge.status).toBe(200);
    expect(h.db.state.review_logs[0].elapsed_ms).toBe(600000);
    expect(h.db.state.study_time_daily[0].question_ms).toBe(600000);

    // 另一个用户：过小的 elapsedMs 被抬到 300。
    const h2 = createHarness();
    const c2 = await h2.register();
    const it2 = await h2.addPending(c2.cookie, 'q.small');
    const small = await h2.review(c2.cookie, baseBody('q.small', it2.queueItemId, 'k-small', { elapsedMs: 100 }));
    expect(small.status).toBe(200);
    expect(h2.db.state.review_logs[0].elapsed_ms).toBe(300);
    expect(h2.db.state.study_time_daily[0].question_ms).toBe(300);
  });

  it('队列项已 done：同 queueItemId 再提交（新 idempotencyKey）→ 409 CONFLICT，不产生第二条日志', async () => {
    const { h, cookie, item } = await setup();
    const first = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'k-1'));
    expect(first.status).toBe(200);
    const second = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'k-2'));
    expect(second.status).toBe(409);
    const err = ApiErrorSchema.parse(await second.json());
    expect(err.error.code).toBe('CONFLICT');
    expect(h.db.state.review_logs.length).toBe(1);
    expect(h.db.state.study_time_daily[0].questions_answered).toBe(1);
    expect(h.db.state.question_state[0].reps).toBe(1);
    expect(h.db.state.daily_queue_items[0].status).toBe('done');
  });

  it('队列项与题目不匹配 → 409 CONFLICT；queueItemId 非 uuid → 404', async () => {
    const { h, cookie, item } = await setup();
    const mismatch = await h.review(cookie, baseBody('q.other', item.queueItemId, 'k-mismatch'));
    expect(mismatch.status).toBe(409);
    expect(ApiErrorSchema.parse(await mismatch.json()).error.code).toBe('CONFLICT');
    expect(h.db.state.review_logs.length).toBe(0);

    const nonUuid = await h.review(cookie, baseBody('q.rev.1', 'not-a-uuid', 'k-nonuuid'));
    expect(nonUuid.status).toBe(404);
    expect(ApiErrorSchema.parse(await nonUuid.json()).error.code).toBe('NOT_FOUND');
  });

  it('同题当日重复（换新队列项 + 新 key）→ 409 CONFLICT「该题今日已作答」（I-15）', async () => {
    const { h, cookie, item } = await setup();
    expect((await h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'k-a'))).status).toBe(200);
    // 已 done 的题可以重新入队（部分唯一索引仅约束 pending）。
    const item2 = await h.addPending(cookie, 'q.rev.1');
    const dup = await h.review(cookie, baseBody('q.rev.1', item2.queueItemId, 'k-b'));
    expect(dup.status).toBe(409);
    expect(ApiErrorSchema.parse(await dup.json()).error.code).toBe('CONFLICT');
    expect(h.db.state.review_logs.length).toBe(1);
    expect(h.db.state.study_time_daily[0].questions_answered).toBe(1);
    // item2 仍是 pending（没有被动过）。
    const row2 = h.db.state.daily_queue_items.find((d) => d.id === item2.queueItemId);
    expect(row2?.status).toBe('pending');
  });

  it('queueItemId=null / 省略：200，正常结算且不动队列项', async () => {
    const { h, cookie, item } = await setup();
    const res = await h.review(cookie, {
      questionId: 'q.rev.1',
      queueItemId: null,
      rating: 4,
      correct: true,
      elapsedMs: 5000,
      idempotencyKey: 'k-null',
    });
    expect(res.status).toBe(200);
    const body = ReviewResponseSchema.parse(await res.json());
    expect(body.replayed).toBe(false);
    expect(h.db.state.review_logs[0].queue_item_id).toBeNull();
    expect(h.db.state.daily_queue_items.find((d) => d.id === item.queueItemId)?.status).toBe('pending');

    // 省略 queueItemId 字段（schema 中 optional）也可。
    const h2 = createHarness();
    const c2 = await h2.register();
    const res2 = await h2.request('/api/review', {
      cookie: c2.cookie,
      body: { questionId: 'q.omit', rating: 3, correct: false, elapsedMs: 800, idempotencyKey: 'k-omit' },
    });
    expect(res2.status).toBe(200);
    expect(h2.db.state.review_logs[0].queue_item_id).toBeNull();
    expect(h2.db.state.study_time_daily[0].questions_correct).toBe(0);
  });

  it('用户隔离：A 的 queueItemId 给 B 用 → 404，B 不被写入、A 的项仍 pending（I-12）', async () => {
    const { h, cookie: cookieA, item } = await setup('q.rev.a');
    const regB = await h.register();
    const bId = h.db.state.users[1].id;

    const res = await h.review(regB.cookie, baseBody('q.rev.a', item.queueItemId, 'k-b-stolen'));
    expect([403, 404]).toContain(res.status);
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('NOT_FOUND');

    expect(h.db.state.review_logs.length).toBe(0);
    expect(h.db.state.question_state.length).toBe(0);
    expect(h.db.state.daily_queue_items.find((d) => d.id === item.queueItemId)?.status).toBe('pending');
    expect(h.db.state.study_time_daily.filter((d) => d.user_id === bId).length).toBe(0);

    // B 可以正常作答同一题（不带 A 的队列项）。
    const own = await h.review(regB.cookie, baseBody('q.rev.a', null, 'k-b-own'));
    expect(own.status).toBe(200);
    const log = h.db.state.review_logs[0];
    expect(log.user_id).toBe(bId);
    // A 的项依然 pending，A 的队列没被 B 的作答改动。
    expect(h.db.state.daily_queue_items.find((d) => d.id === item.queueItemId)?.status).toBe('pending');
  });

  it('并发：同一题两请求 Promise.all（各自 idempotencyKey）→ 仅一个 200、一个 409，只一条 review_log、只一次 done', async () => {
    const { h, cookie, item } = await setup();
    const [r1, r2] = await Promise.all([
      h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'race-1')),
      h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'race-2')),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const conflictRes = r1.status === 409 ? r1 : r2;
    expect(ApiErrorSchema.parse(await conflictRes.json()).error.code).toBe('CONFLICT');

    expect(h.db.state.review_logs.length).toBe(1);
    const done = h.db.state.daily_queue_items.filter((d) => d.status === 'done');
    expect(done.length).toBe(1);
    expect(done[0].id).toBe(item.queueItemId);
    expect(h.db.state.study_time_daily[0].questions_answered).toBe(1);
    expect(h.db.state.question_state[0].reps).toBe(1);

    // 胜出方的响应仍是完整 ReviewResponse。
    const winner = r1.status === 200 ? r1 : r2;
    const okBody = ReviewResponseSchema.parse(await winner.json());
    expect(okBody.replayed).toBe(false);
    expect(okBody.today.answered).toBe(1);
  });

  it('并发：同 idempotencyKey 两请求 → 都 200，一个 replayed:false、一个 replayed:true，仅一条日志', async () => {
    const { h, cookie, item } = await setup();
    const body = baseBody('q.rev.1', item.queueItemId, 'same-key-race');
    const [r1, r2] = await Promise.all([h.review(cookie, body), h.review(cookie, body)]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const j1 = ReviewResponseSchema.parse(await r1.json());
    const j2 = ReviewResponseSchema.parse(await r2.json());
    expect([j1.replayed, j2.replayed].sort()).toEqual([false, true]);
    expect({ ...j1, replayed: false }).toEqual({ ...j2, replayed: false });
    expect(h.db.state.review_logs.length).toBe(1);
    expect(h.db.state.study_time_daily[0].questions_answered).toBe(1);
  });

  it('事务顺序（I-04）：幂等检查 → review_logs → upsert question_state → queue_item done → upsert study_time_daily', async () => {
    const { h, cookie, item } = await setup();
    const res = await h.review(cookie, baseBody('q.rev.1', item.queueItemId, 'k-order'));
    expect(res.status).toBe(200);

    const calls = h.db.calls;
    const tags = calls.map((c) => c.tag);
    const expected = [
      'review.get_by_idem',
      'review.commit',
      'review.step.gate',
      'review.step.insert_log',
      'review.step.upsert_question_state',
      'review.step.mark_queue_item_done',
      'review.step.upsert_study_time_daily',
    ];
    const indexes = expected.map((tag) => tags.indexOf(tag));
    expect(indexes.every((i) => i >= 0)).toBe(true);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);

    // 五个 step 全在同一个 transaction 里（原子提交）。
    const stepCalls = calls.filter((c) => c.tag.startsWith('review.step.'));
    expect(stepCalls.length).toBe(5);
    expect(stepCalls.every((c) => c.mode === 'transaction')).toBe(true);
    // 幂等检查走普通 query、在事务之前。
    const idem = calls.find((c) => c.tag === 'review.get_by_idem')!;
    expect(idem.mode).toBe('query');
    // 事务未被拆分：除 commit 外没有别的写入型调用夹在中间。
    const between = calls.slice(indexes[1], indexes[6] + 1).map((c) => c.tag);
    expect(between).toEqual(expected.slice(1));
  });

  it('401：无 sid；400：缺 idempotencyKey / questionId / 非法 JSON', async () => {
    const { h, cookie } = await setup();
    const unauth = await h.review(undefined as unknown as string, baseBody('q.rev.1', null, 'k-x'));
    expect(unauth.status).toBe(401);

    for (const body of [
      { questionId: 'q.rev.1', rating: 3, correct: true, elapsedMs: 1000 },
      { rating: 3, correct: true, elapsedMs: 1000, idempotencyKey: 'k' },
      { questionId: 'q.rev.1', rating: 3, correct: true, elapsedMs: 1000, idempotencyKey: '' },
      { questionId: 'q.rev.1', rating: 3, correct: 'true', elapsedMs: 1000, idempotencyKey: 'k' },
    ]) {
      const res = await h.request('/api/review', { cookie, body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
  });
});
