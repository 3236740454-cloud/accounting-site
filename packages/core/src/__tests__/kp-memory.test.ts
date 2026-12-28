import { describe, expect, it } from 'vitest';
import type { CardStateDTO } from '@accounting/contracts';
import { DAY_MS, addDays, dayStartUtc, toDayKey } from '../day';
import { retrievability } from '../fsrs';
import {
  FORGET_MARK_FACTOR,
  KP_MIN_STABILITY,
  applyForgetMark,
  forgettingCurveSeries,
  kpRetrievability,
  kpStabilityFromQuestions,
  revertForgetMark,
} from '../kp-memory';

/** 一张已学卡片的合法九字段快照（state=2 Review）。 */
function cardState(overrides: Partial<CardStateDTO> = {}): CardStateDTO {
  return {
    state: 2,
    stability: 10,
    difficulty: 5,
    reps: 3,
    lapses: 1,
    nextDueAt: '2026-12-30T16:00:00.000Z',
    lastReviewAt: '2026-12-28T02:00:00.000Z',
    elapsedDays: 1,
    scheduledDays: 3,
    lastRating: 3,
    ...overrides,
  };
}

/** 固定时钟：2026-12-28 10:00 北京时间（02:00Z）。 */
const NOW = new Date('2026-12-28T02:00:00.000Z');
const LAST = '2026-12-28T02:00:00.000Z';

describe('docs/08 §3 常量：FORGET_MARK_FACTOR / KP_MIN_STABILITY', () => {
  it('FORGET_MARK_FACTOR = { forgot: 0.35, fuzzy: 0.6 }', () => {
    expect(FORGET_MARK_FACTOR).toEqual({ forgot: 0.35, fuzzy: 0.6 });
  });

  it('KP_MIN_STABILITY = 0.2', () => {
    expect(KP_MIN_STABILITY).toBe(0.2);
  });
});

describe('docs/08 §3 kpStabilityFromQuestions：state>0 的题平均 stability', () => {
  it('空数组 → 0', () => {
    expect(kpStabilityFromQuestions([])).toBe(0);
  });

  it('仅新卡（state=0）→ 0（新卡的 stability 不计入）', () => {
    const states = [
      cardState({ state: 0, stability: 3, reps: 0, lapses: 0, lastReviewAt: null }),
      cardState({ state: 0, stability: 99, reps: 0, lapses: 0, lastReviewAt: null }),
    ];
    expect(kpStabilityFromQuestions(states)).toBe(0);
  });

  it('单题已学（state=2, stability=4）→ 4', () => {
    expect(kpStabilityFromQuestions([cardState({ stability: 4 })])).toBe(4);
  });

  it('state 1/2/3 都计入，state 0 排除：stability 2+4+6+100(state 0) → 平均 4', () => {
    const states = [
      cardState({ state: 1, stability: 2 }),
      cardState({ state: 2, stability: 4 }),
      cardState({ state: 3, stability: 6 }),
      cardState({ state: 0, stability: 100, lastReviewAt: null }),
    ];
    expect(kpStabilityFromQuestions(states)).toBe(4);
  });

  it('不修改入参数组', () => {
    const states = [cardState({ stability: 4 }), cardState({ state: 0, stability: 100 })];
    const before = JSON.stringify(states);
    kpStabilityFromQuestions(states);
    expect(JSON.stringify(states)).toBe(before);
    expect(states).toHaveLength(2);
  });
});

describe('docs/08 §3 kpRetrievability：边界（stability<=0 或 lastReviewAt=null → 0）', () => {
  it('stability=0 → 0', () => {
    expect(kpRetrievability(0, LAST, NOW)).toBe(0);
  });

  it('stability<0 → 0', () => {
    expect(kpRetrievability(-1, LAST, NOW)).toBe(0);
  });

  it('stability=NaN → 0', () => {
    expect(kpRetrievability(Number.NaN, LAST, NOW)).toBe(0);
  });

  it('lastReviewAt=null → 0（即使 stability 很大）', () => {
    expect(kpRetrievability(100, null, NOW)).toBe(0);
  });

  it('lastReviewAt 非法日期字符串 → 0', () => {
    expect(kpRetrievability(10, 'not-a-date', NOW)).toBe(0);
  });
});

describe('docs/08 §3 kpRetrievability：刚复习 R=1、随时间单调不增、值域 [0,1]', () => {
  it('lastReviewAt === now（elapsed 0 天）→ R=1', () => {
    expect(kpRetrievability(2.3065, LAST, NOW)).toBe(1);
  });

  it('lastReviewAt 在 now 之后 → elapsedDays clamp 到 0 → R=1', () => {
    const future = new Date(NOW.getTime() + 5 * DAY_MS);
    expect(kpRetrievability(2.3065, future.toISOString(), NOW)).toBe(1);
  });

  it('随天数单调递减：R(day0) > R(day1) > R(day2) > R(day30)', () => {
    const r0 = kpRetrievability(2.3065, LAST, NOW);
    const r1 = kpRetrievability(2.3065, LAST, new Date(NOW.getTime() + DAY_MS));
    const r2 = kpRetrievability(2.3065, LAST, new Date(NOW.getTime() + 2 * DAY_MS));
    const r30 = kpRetrievability(2.3065, LAST, new Date(NOW.getTime() + 30 * DAY_MS));
    expect(r1).toBeLessThan(r0);
    expect(r2).toBeLessThan(r1);
    expect(r30).toBeLessThan(r2);
  });

  it('值始终落在 [0,1] 且为有限数', () => {
    for (const day of [0, 1, 7, 30, 365, 36500]) {
      const r = kpRetrievability(2.3065, LAST, new Date(NOW.getTime() + day * DAY_MS));
      expect(Number.isFinite(r)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
  });

  it('同一时刻：stability 越大 R 越高', () => {
    const later = new Date(NOW.getTime() + 10 * DAY_MS);
    const low = kpRetrievability(2, LAST, later);
    const high = kpRetrievability(20, LAST, later);
    expect(high).toBeGreaterThan(low);
  });
});

describe('docs/08 §3 kpRetrievability：与 ts-fsrs retrievability 同源一致', () => {
  it('Review(2) 卡：kpRetrievability(stability,lastReviewAt,now) === retrievability(state, now)', () => {
    const state = cardState({ stability: 12.5, lastReviewAt: '2026-12-20T02:00:00.000Z' });
    const now = new Date('2026-12-28T02:00:00.000Z');
    expect(kpRetrievability(state.stability, state.lastReviewAt, now)).toBe(
      retrievability(state, now),
    );
  });

  it('Learning(1) 卡同样一致（非 New 状态走同一条遗忘曲线）', () => {
    const state = cardState({ state: 1, stability: 2.3065, lastReviewAt: '2026-12-27T02:00:00.000Z' });
    const now = new Date('2026-12-28T10:30:00.000Z');
    expect(kpRetrievability(state.stability, state.lastReviewAt, now)).toBe(
      retrievability(state, now),
    );
  });
});

describe('docs/08 §3 forgettingCurveSeries：day=0..days，默认 30 → 31 点', () => {
  it('默认参数返回 31 个点，day 依次为 0..30', () => {
    const series = forgettingCurveSeries(2.3065, LAST, NOW);
    expect(series).toHaveLength(31);
    expect(series.map((p) => p.day)).toEqual(Array.from({ length: 31 }, (_, i) => i));
  });

  it('days=7 → 8 个点（day 0..7）；days=0 → 1 个点（day 0）', () => {
    const week = forgettingCurveSeries(2.3065, LAST, NOW, 7);
    expect(week.map((p) => p.day)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const single = forgettingCurveSeries(2.3065, LAST, NOW, 0);
    expect(single).toHaveLength(1);
    expect(single[0]?.day).toBe(0);
  });

  it('每个点与 kpRetrievability(..., now + day*24h) 逐点一致', () => {
    const series = forgettingCurveSeries(2.3065, LAST, NOW, 14);
    for (const point of series) {
      const at = new Date(NOW.getTime() + point.day * DAY_MS);
      expect(point.retention).toBe(kpRetrievability(2.3065, LAST, at));
    }
  });

  it('曲线单调不增（后一天 retention 不大于前一天）', () => {
    const series = forgettingCurveSeries(2.3065, LAST, NOW);
    for (let i = 1; i < series.length; i += 1) {
      expect(series[i]!.retention).toBeLessThanOrEqual(series[i - 1]!.retention);
    }
    expect(series[0]!.retention).toBe(1);
  });

  it('stability<=0 或 lastReviewAt=null → 全 0 曲线', () => {
    expect(forgettingCurveSeries(0, LAST, NOW).every((p) => p.retention === 0)).toBe(true);
    expect(forgettingCurveSeries(2.3, null, NOW).every((p) => p.retention === 0)).toBe(true);
  });

  it('不修改传入的 now 对象', () => {
    const now = new Date(NOW.getTime());
    const before = now.getTime();
    forgettingCurveSeries(2.3065, LAST, now, 30);
    expect(now.getTime()).toBe(before);
  });
});

describe('docs/08 §3 applyForgetMark：forgot 分支（stability×0.35、nextDueAt=now、lapses+1）', () => {
  it('stability 10 → 3.5；nextDueAt = now.toISOString()；lapses+1=2', () => {
    const state = cardState({ stability: 10, lapses: 1, lastRating: 4 });
    const marked = applyForgetMark(state, 'forgot', NOW);
    expect(marked.stability).toBe(3.5);
    expect(marked.nextDueAt).toBe('2026-12-28T02:00:00.000Z');
    expect(marked.lapses).toBe(2);
  });

  it('lastRating 不变；其余字段原样保留', () => {
    const state = cardState({ state: 3, stability: 10, lastRating: 1, difficulty: 7.25, reps: 9 });
    const marked = applyForgetMark(state, 'forgot', NOW);
    expect(marked.lastRating).toBe(1);
    expect(marked.state).toBe(3);
    expect(marked.difficulty).toBe(7.25);
    expect(marked.reps).toBe(9);
    expect(marked.lastReviewAt).toBe(state.lastReviewAt);
    expect(marked.elapsedDays).toBe(state.elapsedDays);
    expect(marked.scheduledDays).toBe(state.scheduledDays);
  });

  it('不修改入参 state（返回新对象）', () => {
    const state = cardState({ stability: 10, lapses: 1 });
    const snapshot = JSON.stringify(state);
    const marked = applyForgetMark(state, 'forgot', NOW);
    expect(marked).not.toBe(state);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(state.stability).toBe(10);
    expect(state.lapses).toBe(1);
  });
});

describe('docs/08 §3 applyForgetMark：fuzzy 分支（stability×0.6、次日北京 00:00 到期）', () => {
  it('北京 10:00（02:00Z）→ 次日北京 00:00 = 2026-12-28T16:00:00.000Z', () => {
    const marked = applyForgetMark(cardState({ stability: 10 }), 'fuzzy', NOW);
    expect(marked.stability).toBe(6);
    expect(marked.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
    expect(marked.lapses).toBe(2);
  });

  it('与 dayStartUtc(addDays(toDayKey(now), 1)) 一致', () => {
    const marked = applyForgetMark(cardState(), 'fuzzy', NOW);
    expect(marked.nextDueAt).toBe(dayStartUtc(addDays(toDayKey(NOW), 1)).toISOString());
  });

  it('北京 23:59:59.999（15:59:59.999Z）→ 仍是当日 16:00Z 的次日零点', () => {
    const nearMidnight = new Date('2026-12-28T15:59:59.999Z');
    expect(toDayKey(nearMidnight)).toBe('2026-12-28');
    const marked = applyForgetMark(cardState(), 'fuzzy', nearMidnight);
    expect(marked.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
  });

  it('北京 00:00:00.000（前一日 16:00Z）→ 当日属于新一天，顺延到 16:00Z', () => {
    const midnight = new Date('2026-12-27T16:00:00.000Z');
    expect(toDayKey(midnight)).toBe('2026-12-28');
    const marked = applyForgetMark(cardState(), 'fuzzy', midnight);
    expect(marked.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
  });

  it('北京 00:00 边界（16:00:00.000Z）→ 次日再顺延一天 = 2026-12-29T16:00:00.000Z', () => {
    const utc16 = new Date('2026-12-28T16:00:00.000Z');
    expect(toDayKey(utc16)).toBe('2026-12-29');
    const marked = applyForgetMark(cardState(), 'fuzzy', utc16);
    expect(marked.nextDueAt).toBe('2026-12-29T16:00:00.000Z');
  });

  it('不修改入参 state；lastRating 不变', () => {
    const state = cardState({ stability: 10, lastRating: 2 });
    const snapshot = JSON.stringify(state);
    const marked = applyForgetMark(state, 'fuzzy', NOW);
    expect(marked).not.toBe(state);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(marked.lastRating).toBe(2);
  });
});

describe('docs/08 §3 applyForgetMark：stability 下限 KP_MIN_STABILITY=0.2', () => {
  it('forgot：0.5 × 0.35 = 0.175 → clamp 到 0.2', () => {
    expect(applyForgetMark(cardState({ stability: 0.5 }), 'forgot', NOW).stability).toBe(0.2);
  });

  it('fuzzy：0.3 × 0.6 = 0.18 → clamp 到 0.2', () => {
    expect(applyForgetMark(cardState({ stability: 0.3 }), 'fuzzy', NOW).stability).toBe(0.2);
  });

  it('stability=0：两种标记都落到下限 0.2', () => {
    expect(applyForgetMark(cardState({ stability: 0 }), 'forgot', NOW).stability).toBe(0.2);
    expect(applyForgetMark(cardState({ stability: 0 }), 'fuzzy', NOW).stability).toBe(0.2);
  });

  it('恰好大于下限：10 × 0.35 = 3.5 不被 clamp', () => {
    expect(applyForgetMark(cardState({ stability: 10 }), 'forgot', NOW).stability).toBe(3.5);
  });

  it('下限之上但衰减后低于 0.2：0.4 × 0.35 = 0.14 → 0.2', () => {
    expect(applyForgetMark(cardState({ stability: 0.4 }), 'forgot', NOW).stability).toBe(0.2);
  });
});

describe('docs/08 §3 revertForgetMark：原样恢复 before', () => {
  it('forgot 标记后 revert → 与 before 深度相等且逐字段一致', () => {
    const before = cardState({ stability: 10, lapses: 1, nextDueAt: '2026-12-30T16:00:00.000Z' });
    const marked = applyForgetMark(before, 'forgot', NOW);
    const reverted = revertForgetMark(marked, before);
    expect(reverted).toEqual(before);
    expect(reverted.stability).toBe(10);
    expect(reverted.lapses).toBe(1);
    expect(reverted.nextDueAt).toBe('2026-12-30T16:00:00.000Z');
  });

  it('fuzzy 标记后 revert → 同样原样恢复', () => {
    const before = cardState({ stability: 6, lapses: 2, lastRating: 4 });
    const marked = applyForgetMark(before, 'fuzzy', NOW);
    expect(revertForgetMark(marked, before)).toEqual(before);
  });

  it('返回新对象、不修改入参 before 与 state', () => {
    const before = cardState({ stability: 10 });
    const marked = applyForgetMark(before, 'fuzzy', NOW);
    const beforeSnap = JSON.stringify(before);
    const markedSnap = JSON.stringify(marked);
    const reverted = revertForgetMark(marked, before);
    expect(reverted).not.toBe(before);
    expect(JSON.stringify(before)).toBe(beforeSnap);
    expect(JSON.stringify(marked)).toBe(markedSnap);
  });

  it('第二次 revert 的结果与第一次一致（确定性）', () => {
    const before = cardState();
    const marked = applyForgetMark(before, 'forgot', NOW);
    const first = revertForgetMark(marked, before);
    const second = revertForgetMark(marked, before);
    expect(second).toEqual(first);
  });
});

describe('docs/08 §3 纯函数与确定性（now 注入、无副作用）', () => {
  it('applyForgetMark 同一输入两次调用结果深度相等（确定性）', () => {
    const state = cardState({ stability: 8 });
    const a = applyForgetMark(state, 'fuzzy', NOW);
    const b = applyForgetMark(state, 'fuzzy', NOW);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('kpRetrievability 只依赖传入的 now：两个不同 Date 对象但同一时刻 → 结果相同', () => {
    const a = kpRetrievability(12.5, LAST, new Date(NOW.getTime()));
    const b = kpRetrievability(12.5, LAST, new Date(NOW.getTime()));
    expect(a).toBe(b);
  });

  it('forgettingCurveSeries 两次调用结果深度相等且互不共享数组', () => {
    const a = forgettingCurveSeries(2.3065, LAST, NOW);
    const b = forgettingCurveSeries(2.3065, LAST, NOW);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('kpStabilityFromQuestions 只读入参，返回值与调用顺序无关', () => {
    const states = [cardState({ state: 1, stability: 3 }), cardState({ state: 2, stability: 5 })];
    const forward = kpStabilityFromQuestions(states);
    const backward = kpStabilityFromQuestions([...states].reverse());
    expect(forward).toBe(4);
    expect(backward).toBe(4);
  });
});
