import { describe, expect, it } from 'vitest';
import { createEmptyCard, fsrs } from 'ts-fsrs';
import type { Rating } from '@accounting/contracts';
import { DAY_MS, addDays, dayStartUtc, toDayKey } from '../../day';
import {
  DEFAULT_FSRS_CONFIG,
  preview,
  retrievability,
  schedule,
  type CardState,
  type FSRSConfig,
} from '../index';
import goldenJson from '../golden.json';

interface GoldenStep {
  rating: number;
  state: number;
  stability: number;
  difficulty: number;
  nextDueAt: string;
  scheduledDays: number;
  reps: number;
  lapses: number;
}

interface GoldenSequence {
  id: string;
  ratings: number[];
  steps: GoldenStep[];
}

interface GoldenFile {
  now: string;
  config: FSRSConfig;
  sequences: GoldenSequence[];
}

const GOLDEN = goldenJson as unknown as GoldenFile;
const NOW = new Date(GOLDEN.now);
const CFG: FSRSConfig = GOLDEN.config;

function seq(id: string): GoldenSequence {
  const found = GOLDEN.sequences.find((s) => s.id === id);
  if (!found) throw new Error(`golden sequence not found: ${id}`);
  return found;
}

/** 参考实现：ts-fsrs 直接持卡 + D2–D5 归一（不经过 packages/core 的 schedule）。 */
function referenceSteps(ratings: Rating[], now: Date, cfg: FSRSConfig): GoldenStep[] {
  const f = fsrs({
    request_retention: cfg.requestRetention,
    maximum_interval: cfg.maximumIntervalDays,
    enable_fuzz: cfg.enableFuzz,
    enable_short_term: true,
  });
  let card = createEmptyCard(now);
  return ratings.map((rating) => {
    const { card: next } = f.next(card, now, rating);
    const dayFloor = dayStartUtc(toDayKey(next.due));
    const minDue = dayStartUtc(addDays(toDayKey(now), 1));
    const nextDue = new Date(Math.max(dayFloor.getTime(), minDue.getTime()));
    const scheduledDays = Math.max(
      1,
      Math.round((nextDue.getTime() - now.getTime()) / DAY_MS),
    );
    const step: GoldenStep = {
      rating,
      state: next.state,
      stability: next.stability,
      difficulty: next.difficulty,
      nextDueAt: nextDue.toISOString(),
      scheduledDays,
      reps: next.reps,
      lapses: next.lapses,
    };
    card = next;
    return step;
  });
}

describe('03 §2.4 FSRS 黄金用例：[新卡→3→3→1→3→4] 与 [新卡→1→2]（golden.json 对拍）', () => {
  it('golden.json 固定时钟 = 2026-12-28T02:00:00.000Z（北京 10:00），配置 = 默认 {0.9, 36500, false}', () => {
    expect(GOLDEN.now).toBe('2026-12-28T02:00:00.000Z');
    expect(GOLDEN.config).toEqual({
      requestRetention: 0.9,
      maximumIntervalDays: 36500,
      enableFuzz: false,
    });
    expect(DEFAULT_FSRS_CONFIG).toEqual({
      requestRetention: 0.9,
      maximumIntervalDays: 36500,
      enableFuzz: false,
    });
  });

  it('两条序列齐备：new-3-3-1-3-4（5 步）与 new-1-2（2 步）', () => {
    expect(GOLDEN.sequences.map((s) => s.id)).toEqual(['new-3-3-1-3-4', 'new-1-2']);
    expect(seq('new-3-3-1-3-4').ratings).toEqual([3, 3, 1, 3, 4]);
    expect(seq('new-3-3-1-3-4').steps).toHaveLength(5);
    expect(seq('new-1-2').ratings).toEqual([1, 2]);
    expect(seq('new-1-2').steps).toHaveLength(2);
  });

  it('序列 [新卡→3→3→1→3→4]：schedule 链式重放逐步与 golden 对拍', () => {
    const golden = seq('new-3-3-1-3-4');
    let state: CardState | null = null;
    golden.ratings.forEach((rating, i) => {
      state = schedule(state, rating as Rating, NOW, CFG);
      const expected = golden.steps[i];
      expect(state.state).toBe(expected.state);
      expect(state.stability).toBe(expected.stability);
      expect(state.difficulty).toBe(expected.difficulty);
      expect(state.nextDueAt).toBe(expected.nextDueAt);
      expect(state.scheduledDays).toBe(expected.scheduledDays);
      expect(state.reps).toBe(expected.reps);
      expect(state.lapses).toBe(expected.lapses);
      expect(state.lastReviewAt).toBe(NOW.toISOString());
      expect(state.lastRating).toBe(rating);
      expect(state.elapsedDays).toBe(0);
    });
  });

  it('序列 [新卡→1→2]：schedule 链式重放逐步与 golden 对拍', () => {
    const golden = seq('new-1-2');
    let state: CardState | null = null;
    golden.ratings.forEach((rating, i) => {
      state = schedule(state, rating as Rating, NOW, CFG);
      const expected = golden.steps[i];
      expect(state.state).toBe(expected.state);
      expect(state.stability).toBe(expected.stability);
      expect(state.difficulty).toBe(expected.difficulty);
      expect(state.nextDueAt).toBe(expected.nextDueAt);
      expect(state.scheduledDays).toBe(expected.scheduledDays);
      expect(state.reps).toBe(expected.reps);
      expect(state.lapses).toBe(expected.lapses);
    });
  });

  it('参考实现（ts-fsrs 直接持卡 + D2–D5 归一）与 golden 对拍一致', () => {
    for (const golden of GOLDEN.sequences) {
      const reference = referenceSteps(golden.ratings as Rating[], NOW, CFG);
      expect(reference).toEqual(golden.steps);
    }
  });

  it('黄金路径关键值：state/nextDueAt/scheduledDays 手算基线', () => {
    const a = seq('new-3-3-1-3-4').steps;
    expect(a.map((s) => s.state)).toEqual([1, 2, 3, 2, 2]);
    expect(a.map((s) => s.scheduledDays)).toEqual([1, 2, 1, 1, 3]);
    expect(a.map((s) => s.nextDueAt)).toEqual([
      '2026-12-28T16:00:00.000Z',
      '2026-12-29T16:00:00.000Z',
      '2026-12-28T16:00:00.000Z',
      '2026-12-28T16:00:00.000Z',
      '2026-12-30T16:00:00.000Z',
    ]);
    expect(a.map((s) => s.reps)).toEqual([1, 2, 3, 4, 5]);
    expect(a.map((s) => s.lapses)).toEqual([0, 0, 1, 1, 1]);

    const b = seq('new-1-2').steps;
    expect(b.map((s) => s.state)).toEqual([1, 1]);
    expect(b.map((s) => s.nextDueAt)).toEqual([
      '2026-12-28T16:00:00.000Z',
      '2026-12-28T16:00:00.000Z',
    ]);
    expect(b.map((s) => s.scheduledDays)).toEqual([1, 1]);
  });
});

describe('03 §9 fsrs：rating 1 推明天', () => {
  it('新卡评 1 → nextDueAt = 2026-12-28T16:00:00.000Z（北京 12-29 00:00），scheduledDays = 1', () => {
    const next = schedule(null, 1, NOW, DEFAULT_FSRS_CONFIG);
    expect(next.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
    expect(next.scheduledDays).toBe(1);
    expect(next.state).toBe(1);
  });

  it('复习中的卡评 1（Relearning）同样推到明天 00:00，不留在当天', () => {
    let state: CardState | null = null;
    state = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    state = schedule(state, 3, NOW, DEFAULT_FSRS_CONFIG);
    const lapsed = schedule(state, 1, NOW, DEFAULT_FSRS_CONFIG);
    expect(lapsed.state).toBe(3);
    expect(lapsed.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
    expect(lapsed.scheduledDays).toBe(1);
    // ts-fsrs 原始 due 是 now + 10 分钟（当天 10:10 北京），但归一后必须推到明天
    const fsrsRaw = fsrs({
      request_retention: CFG.requestRetention,
      maximum_interval: CFG.maximumIntervalDays,
      enable_fuzz: CFG.enableFuzz,
      enable_short_term: true,
    });
    const { card } = fsrsRaw.next(referenceCard(state), NOW, 1);
    expect(card.due.toISOString()).toBe('2026-12-28T02:10:00.000Z');
  });
});

/** 测试辅助：把 golden 第 2 步后的状态构造成 ts-fsrs Card 形状（用于验证原始 due 与归一差异）。 */
function referenceCard(state: CardState) {
  return {
    due: new Date(state.nextDueAt ?? NOW),
    stability: state.stability,
    difficulty: state.difficulty,
    scheduled_days: state.scheduledDays,
    learning_steps: 0,
    reps: state.reps,
    lapses: state.lapses,
    state: state.state,
    last_review: state.lastReviewAt ? new Date(state.lastReviewAt) : undefined,
  };
}

describe('03 §9 fsrs：nextDueAt ≥ 明天 00:00（任意时刻作答）', () => {
  it('北京 23:59:59 作答（2026-12-28T15:59:59Z）→ 次日北京 00:00 到期（2026-12-28T16:00:00Z），scheduledDays 仍 ≥ 1', () => {
    const lateNow = new Date('2026-12-28T15:59:59.000Z');
    const next = schedule(null, 1, lateNow, DEFAULT_FSRS_CONFIG);
    expect(next.nextDueAt).toBe('2026-12-28T16:00:00.000Z');
    expect(next.scheduledDays).toBe(1);
    expect(Date.parse(next.nextDueAt as string)).toBeGreaterThanOrEqual(
      dayStartUtc(addDays(toDayKey(lateNow), 1)).getTime(),
    );
  });

  it('北京 00:00:00 作答（2026-12-28T16:00:00Z，已是 12-29）→ 评 3 的新卡推到 12-30 北京 00:00（2026-12-29T16:00:00Z）', () => {
    const midnightNow = new Date('2026-12-28T16:00:00.000Z');
    const next = schedule(null, 3, midnightNow, DEFAULT_FSRS_CONFIG);
    expect(toDayKey(midnightNow)).toBe('2026-12-29');
    expect(next.nextDueAt).toBe('2026-12-29T16:00:00.000Z');
    expect(next.scheduledDays).toBe(1);
  });

  it('任意时刻任意评分：nextDueAt ≥ 次日北京 00:00 且 scheduledDays ≥ 1', () => {
    const nows = [
      '2026-12-28T00:00:00.000Z',
      '2026-12-28T02:00:00.000Z',
      '2026-12-28T09:30:00.000Z',
      '2026-12-28T15:00:00.000Z',
      '2026-12-28T15:59:59.999Z',
      '2026-12-28T16:00:00.000Z',
      '2026-12-31T15:59:59.000Z',
    ];
    const ratings: Rating[] = [1, 2, 3, 4];
    for (const iso of nows) {
      const now = new Date(iso);
      const minDue = dayStartUtc(addDays(toDayKey(now), 1)).getTime();
      for (const rating of ratings) {
        const next = schedule(null, rating, now, DEFAULT_FSRS_CONFIG);
        expect(Date.parse(next.nextDueAt as string)).toBeGreaterThanOrEqual(minDue);
        expect(next.scheduledDays).toBeGreaterThanOrEqual(1);
        // nextDueAt 必须恰好是某个北京日的 00:00（= 前一日 16:00Z）
        expect(next.nextDueAt).toBe(
          dayStartUtc(toDayKey(new Date(next.nextDueAt as string))).toISOString(),
        );
      }
    }
  });

  it('复习题长间隔：评 4 后的 nextDueAt 落在北京某日 00:00（前一日 16:00Z），scheduledDays = round(间隔天)', () => {
    let state: CardState | null = null;
    state = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    state = schedule(state, 3, NOW, DEFAULT_FSRS_CONFIG);
    const easy = schedule(state, 4, NOW, DEFAULT_FSRS_CONFIG);
    // ts-fsrs 直接持卡：评 4 → 间隔 4 天（due 2027-01-01T02:00Z）→ 北京日 floor 到 2026-12-31 16:00Z
    expect(easy.scheduledDays).toBe(4);
    expect(easy.nextDueAt).toBe('2026-12-31T16:00:00.000Z');
    const gapDays = (Date.parse(easy.nextDueAt as string) - NOW.getTime()) / DAY_MS;
    expect(gapDays).toBeGreaterThan(3);
    expect(gapDays).toBeLessThan(4);
    expect(Math.round(gapDays)).toBe(easy.scheduledDays);
  });
});

describe('03 §9 fsrs：确定性（同输入两次同输出）', () => {
  it('同一 (state, rating, now, cfg) 两次 schedule 深相等', () => {
    let state: CardState | null = null;
    state = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    state = schedule(state, 3, NOW, DEFAULT_FSRS_CONFIG);
    const a = schedule(state, 1, NOW, DEFAULT_FSRS_CONFIG);
    const b = schedule(state, 1, NOW, DEFAULT_FSRS_CONFIG);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('两条独立链从同一起点重放得到完全相同结果（无隐藏状态/随机）', () => {
    const ratings: Rating[] = [3, 3, 1, 3, 4];
    const run = (): CardState[] => {
      const out: CardState[] = [];
      let state: CardState | null = null;
      for (const rating of ratings) {
        state = schedule(state, rating, NOW, DEFAULT_FSRS_CONFIG);
        out.push(state);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it('preview 两次结果深相等', () => {
    expect(preview(null, NOW, DEFAULT_FSRS_CONFIG)).toEqual(preview(null, NOW, DEFAULT_FSRS_CONFIG));
  });

  it('schedule 不修改传入的 state 对象', () => {
    const base = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    const snapshot = JSON.parse(JSON.stringify(base)) as CardState;
    schedule(base, 4, NOW, DEFAULT_FSRS_CONFIG);
    expect(base).toEqual(snapshot);
  });
});

describe('03 §2.1 fsrs：状态映射、字段回填与 preview', () => {
  it('状态 0..3 与 ts-fsrs 一致：New→Learning(1)；Learning 评 1→3 留在 Learning（步骤 0→1），再评 3 毕业到 Review(2)；Review 评 1→Relearning(3)', () => {
    const learning = schedule(null, 1, NOW, DEFAULT_FSRS_CONFIG);
    expect(learning.state).toBe(1);
    const stillLearning = schedule(learning, 3, NOW, DEFAULT_FSRS_CONFIG);
    // ts-fsrs 直接持卡：new→1 后 learning_steps=0，评 3 只推进到 steps=1，仍是 Learning
    expect(stillLearning.state).toBe(1);
    const graduated = schedule(stillLearning, 3, NOW, DEFAULT_FSRS_CONFIG);
    expect(graduated.state).toBe(2);
    const relearning = schedule(graduated, 1, NOW, DEFAULT_FSRS_CONFIG);
    expect(relearning.state).toBe(3);
    const backToReview = schedule(relearning, 3, NOW, DEFAULT_FSRS_CONFIG);
    expect(backToReview.state).toBe(2);
  });

  it('preview 返回 4 档且每档 nextDueAt ≥ 明天 00:00、intervalDays ≥ 1', () => {
    const items = preview(null, NOW, DEFAULT_FSRS_CONFIG);
    expect(items.map((i) => i.rating)).toEqual([1, 2, 3, 4]);
    for (const item of items) {
      expect(item.nextDueAt >= '2026-12-28T16:00:00.000Z').toBe(true);
      expect(item.intervalDays).toBeGreaterThanOrEqual(1);
    }
  });

  it('preview 的每档等于单独 schedule 的结果', () => {
    let state: CardState | null = null;
    state = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    state = schedule(state, 3, NOW, DEFAULT_FSRS_CONFIG);
    const fromPreview = preview(state, NOW, DEFAULT_FSRS_CONFIG);
    for (const item of fromPreview) {
      const single = schedule(state, item.rating, NOW, DEFAULT_FSRS_CONFIG);
      expect(item.nextDueAt).toBe(single.nextDueAt);
      expect(item.intervalDays).toBe(single.scheduledDays);
    }
  });

  it('elapsedDays = floor((now - lastReviewAt) / DAY_MS)；首次评为 0', () => {
    const first = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    expect(first.elapsedDays).toBe(0);
    expect(first.lastReviewAt).toBe('2026-12-28T02:00:00.000Z');
    expect(first.lastRating).toBe(3);

    const threeDaysLater = new Date(NOW.getTime() + 3 * DAY_MS);
    const second = schedule(first, 3, threeDaysLater, DEFAULT_FSRS_CONFIG);
    expect(second.elapsedDays).toBe(3);
    expect(second.lastReviewAt).toBe(threeDaysLater.toISOString());
    expect(second.lastRating).toBe(3);

    const almostThreeDays = new Date(NOW.getTime() + 3 * DAY_MS - 1);
    const third = schedule(first, 3, almostThreeDays, DEFAULT_FSRS_CONFIG);
    expect(third.elapsedDays).toBe(2);
  });

  it('nextDueAt 已过去的旧 state 仍可继续调度（不依赖系统时钟）', () => {
    const overdue: CardState = {
      state: 2,
      stability: 2.3065,
      difficulty: 5,
      reps: 4,
      lapses: 1,
      nextDueAt: '2026-12-01T16:00:00.000Z',
      lastReviewAt: '2026-11-29T02:00:00.000Z',
      elapsedDays: 0,
      scheduledDays: 2,
      lastRating: 3,
    };
    const next = schedule(overdue, 3, NOW, DEFAULT_FSRS_CONFIG);
    expect(next.elapsedDays).toBe(29);
    expect(next.reps).toBe(5);
    expect(next.lapses).toBe(1);
    expect(next.state).toBe(2);
    expect(Date.parse(next.nextDueAt as string)).toBeGreaterThanOrEqual(
      Date.parse('2026-12-28T16:00:00.000Z'),
    );
  });
});

describe('03 §2.1 fsrs：retrievability（0..1，无 I/O）', () => {
  it('null 与 新卡（state=0）→ 0', () => {
    expect(retrievability(null, NOW)).toBe(0);
    const newCard: CardState = {
      state: 0,
      stability: 0,
      difficulty: 0,
      reps: 0,
      lapses: 0,
      nextDueAt: null,
      lastReviewAt: null,
      elapsedDays: 0,
      scheduledDays: 0,
      lastRating: null,
    };
    expect(retrievability(newCard, NOW)).toBe(0);
  });

  it('state>0 但缺 lastReviewAt → 0（无历史不推算）', () => {
    const broken: CardState = {
      state: 2,
      stability: 2,
      difficulty: 5,
      reps: 1,
      lapses: 0,
      nextDueAt: '2026-12-29T16:00:00.000Z',
      lastReviewAt: null,
      elapsedDays: 0,
      scheduledDays: 1,
      lastRating: 3,
    };
    expect(retrievability(broken, NOW)).toBe(0);
  });

  it('刚复习完 retrievability = 1；随时间衰减且落在 (0, 1)', () => {
    let state: CardState | null = null;
    state = schedule(null, 3, NOW, DEFAULT_FSRS_CONFIG);
    state = schedule(state, 3, NOW, DEFAULT_FSRS_CONFIG);
    const r0 = retrievability(state, NOW);
    const r1 = retrievability(state, new Date(NOW.getTime() + DAY_MS));
    const r2 = retrievability(state, new Date(NOW.getTime() + 2 * DAY_MS));
    expect(r0).toBeCloseTo(1, 10);
    expect(r1).toBeGreaterThan(0);
    expect(r1).toBeLessThan(1);
    expect(r2).toBeLessThan(r1);
    expect(r2).toBeGreaterThan(0);
    // FSRS-6 遗忘曲线：stability=2.3065 时，t=1 天 → 0.9468475；t=2 天 → 0.90949326（与 ts-fsrs 直接调用一致）
    expect(r1).toBeCloseTo(0.9468475, 6);
    expect(r2).toBeCloseTo(0.90949326, 6);
  });
});
