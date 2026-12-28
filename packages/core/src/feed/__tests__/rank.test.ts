import { describe, expect, it } from 'vitest';
import type {
  CardStateDTO,
  QueueItemDTO,
  QuestionDTO,
  SettingsDTO,
} from '@accounting/contracts';
import { DEFAULT_SETTINGS, FIXTURE_QUESTION } from '@accounting/contracts';
import {
  DUE_URGENCY_WINDOW_MS,
  RANK_WEIGHTS,
  rankQueue,
  scoreRankItem,
  type RankContext,
  type RankInputItem,
} from '../rank';

const NOW = new Date('2026-12-28T02:00:00.000Z');
const NOW_MS = NOW.getTime();
const HOUR_MS = 3_600_000;
const DAY = '2026-12-28';
const SETTINGS: SettingsDTO = { ...DEFAULT_SETTINGS };

function ctx(over: Partial<RankContext> = {}): RankContext {
  return { settings: SETTINGS, pinIds: new Set<string>(), now: NOW, ...over };
}

function q(over: Partial<QuestionDTO> & { id: string }): QuestionDTO {
  return { ...FIXTURE_QUESTION, ...over };
}

function item(
  questionId: string,
  origin: QueueItemDTO['origin'],
  over: Partial<QueueItemDTO> = {},
): QueueItemDTO {
  return {
    queueItemId: `qi-${questionId}`,
    questionId,
    origin,
    dayKey: DAY,
    status: 'pending',
    state: null,
    ...over,
  };
}

function st(over: Partial<CardStateDTO> = {}): CardStateDTO {
  return {
    state: 2,
    stability: 3,
    difficulty: 5,
    reps: 2,
    lapses: 0,
    nextDueAt: '2026-12-28T00:00:00.000Z',
    lastReviewAt: '2026-12-25T02:00:00.000Z',
    elapsedDays: 3,
    scheduledDays: 3,
    lastRating: 3,
    ...over,
  };
}

function entry(
  questionId: string,
  over: {
    origin?: QueueItemDTO['origin'];
    difficulty?: number;
    kpIds?: string[];
    state?: CardStateDTO | null;
    nextDueAt?: string | null;
    qid?: string;
  } = {},
): RankInputItem {
  const state: CardStateDTO | null =
    over.state === null
      ? null
      : st({ ...(over.state ?? {}), ...(over.nextDueAt !== undefined ? { nextDueAt: over.nextDueAt } : {}) });
  return {
    item: item(over.qid ?? questionId, over.origin ?? 'review'),
    question: q({
      id: over.qid ?? questionId,
      difficulty: over.difficulty ?? 3,
      kpIds: over.kpIds ?? [],
    }),
    state: over.nextDueAt === null && over.state === undefined ? null : state,
  };
}

describe('03 §5.2 黄金排序：6 条输入按 finalScore 降序 [D, N, P, L, U, R]', () => {
  // D：到期最久（u=1）+ 难度适中（fit=1）+ pin 命中（int=1）+ review（fresh=0.2）→ 0.88
  const D: RankInputItem = entry('q-d', {
    origin: 'review',
    difficulty: 3,
    state: st({ nextDueAt: new Date(NOW_MS - 100 * HOUR_MS).toISOString() }),
  });
  // N：无历史（u=0.6）+ 难度适中（fit=1）+ 未 pin（0.4）+ new（1）→ 0.70
  const N: RankInputItem = { ...entry('q-n', { origin: 'new', difficulty: 3 }), state: null };
  // P：kp 命中 pin（int=1）+ 到期 24h（u=0.5）+ 难度适中 + review → 0.655
  const P: RankInputItem = entry('q-p', {
    difficulty: 3,
    kpIds: ['kp.accounting.inventory-measurement'],
    state: st({ nextDueAt: new Date(NOW_MS - 24 * HOUR_MS).toISOString() }),
  });
  // L：new + 难度 1（fit=0）+ 未 pin（0.4）+ 无历史（u=0.6）→ 0.50
  const L: RankInputItem = { ...entry('q-l', { origin: 'new', difficulty: 1 }), state: null };
  // U：review + 难度 2（fit=0.5）+ 未 pin（0.4）+ 无历史（u=0.6）→ 0.48
  const U: RankInputItem = { ...entry('q-u', { origin: 'review', difficulty: 2 }), state: null };
  // R：未到期（u=0）+ 难度 5（fit=0）+ 未 pin（0.4）+ review → 0.11
  const R: RankInputItem = entry('q-r', {
    origin: 'review',
    difficulty: 5,
    state: st({ nextDueAt: new Date(NOW_MS + 10 * HOUR_MS).toISOString() }),
  });

  it('权重常量 = 0.45 / 0.20 / 0.20 / 0.15', () => {
    expect(RANK_WEIGHTS).toEqual({
      dueUrgency: 0.45,
      difficultyFit: 0.2,
      interest: 0.2,
      freshness: 0.15,
    });
    expect(DUE_URGENCY_WINDOW_MS).toBe(48 * HOUR_MS);
  });

  it('逐条分项与 finalScore 对拍（D=0.88, N=0.70, P=0.655, L=0.50, U=0.48, R=0.11）', () => {
    const c = ctx({ pinIds: new Set(['q-d', 'kp.accounting.inventory-measurement']) });
    // 分项精确对拍；finalScore 是浮点加权和（如 0.8800000000000001），用 toBeCloseTo 收口
    const sD = scoreRankItem(D, c);
    expect(sD).toMatchObject({ dueUrgency: 1, difficultyFit: 1, interest: 1, freshness: 0.2 });
    expect(sD.finalScore).toBeCloseTo(0.88, 12);
    const sN = scoreRankItem(N, c);
    expect(sN).toMatchObject({ dueUrgency: 0.6, difficultyFit: 1, interest: 0.4, freshness: 1 });
    expect(sN.finalScore).toBeCloseTo(0.7, 12);
    const sP = scoreRankItem(P, c);
    expect(sP).toMatchObject({ dueUrgency: 0.5, difficultyFit: 1, interest: 1, freshness: 0.2 });
    expect(sP.finalScore).toBeCloseTo(0.655, 12);
    const sL = scoreRankItem(L, c);
    expect(sL).toMatchObject({ dueUrgency: 0.6, difficultyFit: 0, interest: 0.4, freshness: 1 });
    expect(sL.finalScore).toBeCloseTo(0.5, 12);
    const sU = scoreRankItem(U, c);
    expect(sU).toMatchObject({ dueUrgency: 0.6, difficultyFit: 0.5, interest: 0.4, freshness: 0.2 });
    expect(sU.finalScore).toBeCloseTo(0.48, 12);
    const sR = scoreRankItem(R, c);
    expect(sR).toMatchObject({ dueUrgency: 0, difficultyFit: 0, interest: 0.4, freshness: 0.2 });
    expect(sR.finalScore).toBeCloseTo(0.11, 12);
  });

  it('rankQueue 输出顺序 [D, N, P, L, U, R]', () => {
    const c = ctx({ pinIds: new Set(['q-d', 'kp.accounting.inventory-measurement']) });
    const input = [R, U, L, P, N, D];
    const out = rankQueue(input, c);
    expect(out.map((e) => e.item.questionId)).toEqual(['q-d', 'q-n', 'q-p', 'q-l', 'q-u', 'q-r']);
  });

  it('rankQueue 不修改入参数组，返回新数组且元素为原引用', () => {
    const c = ctx({ pinIds: new Set(['q-d', 'kp.accounting.inventory-measurement']) });
    const input = [R, U, L, P, N, D];
    const snapshot = input.slice();
    const out = rankQueue(input, c);
    expect(input).toEqual(snapshot);
    expect(out).not.toBe(input);
    out.forEach((e) => expect(input).toContain(e));
  });
});

describe('03 §5.1 dueUrgency：有 state 且 nextDueAt 时 clamp((now−nextDueAt)/48h, 0, 1)，否则 0.6', () => {
  it('无 state（新题）→ 0.6', () => {
    const e: RankInputItem = { ...entry('q1'), state: null };
    expect(scoreRankItem(e, ctx()).dueUrgency).toBe(0.6);
  });

  it('有 state 但 nextDueAt 为 null → 0.6', () => {
    const e = entry('q1', { state: st({ nextDueAt: null }) });
    expect(scoreRankItem(e, ctx()).dueUrgency).toBe(0.6);
  });

  it('nextDueAt 恰等于 now → 0', () => {
    const e = entry('q1', { state: st({ nextDueAt: NOW.toISOString() }) });
    expect(scoreRankItem(e, ctx()).dueUrgency).toBe(0);
  });

  it('nextDueAt = now − 24h → 0.5；now − 48h → 1；now − 96h → clamp 到 1', () => {
    const at24 = entry('q1', {
      state: st({ nextDueAt: new Date(NOW_MS - 24 * HOUR_MS).toISOString() }),
    });
    const at48 = entry('q2', {
      state: st({ nextDueAt: new Date(NOW_MS - 48 * HOUR_MS).toISOString() }),
    });
    const at96 = entry('q3', {
      state: st({ nextDueAt: new Date(NOW_MS - 96 * HOUR_MS).toISOString() }),
    });
    expect(scoreRankItem(at24, ctx()).dueUrgency).toBe(0.5);
    expect(scoreRankItem(at48, ctx()).dueUrgency).toBe(1);
    expect(scoreRankItem(at96, ctx()).dueUrgency).toBe(1);
  });

  it('nextDueAt 在未来 → clamp 到 0（即使 1 小时/很久以后）', () => {
    const soon = entry('q1', {
      state: st({ nextDueAt: new Date(NOW_MS + 1 * HOUR_MS).toISOString() }),
    });
    const far = entry('q2', {
      state: st({ nextDueAt: new Date(NOW_MS + 1000 * HOUR_MS).toISOString() }),
    });
    expect(scoreRankItem(soon, ctx()).dueUrgency).toBe(0);
    expect(scoreRankItem(far, ctx()).dueUrgency).toBe(0);
  });

  it('nextDueAt = now − 12h → 0.25（线性）', () => {
    const e = entry('q1', {
      state: st({ nextDueAt: new Date(NOW_MS - 12 * HOUR_MS).toISOString() }),
    });
    expect(scoreRankItem(e, ctx()).dueUrgency).toBe(0.25);
  });
});

describe('03 §5.1 difficultyFit = 1 − |difficulty − 3| / 2', () => {
  it('难度 1..5 → 0 / 0.5 / 1 / 0.5 / 0', () => {
    const c = ctx();
    expect(scoreRankItem(entry('q1', { difficulty: 1 }), c).difficultyFit).toBe(0);
    expect(scoreRankItem(entry('q2', { difficulty: 2 }), c).difficultyFit).toBe(0.5);
    expect(scoreRankItem(entry('q3', { difficulty: 3 }), c).difficultyFit).toBe(1);
    expect(scoreRankItem(entry('q4', { difficulty: 4 }), c).difficultyFit).toBe(0.5);
    expect(scoreRankItem(entry('q5', { difficulty: 5 }), c).difficultyFit).toBe(0);
  });

  it('确定性：相同难度两次计算相等', () => {
    const c = ctx();
    expect(scoreRankItem(entry('q1', { difficulty: 2 }), c).difficultyFit).toBe(
      scoreRankItem(entry('q1', { difficulty: 2 }), c).difficultyFit,
    );
  });
});

describe('03 §5.1 interest：pin 命中 questionId 或任一 kpId → 1，否则 0.4', () => {
  it('未 pin → 0.4', () => {
    expect(scoreRankItem(entry('q1', { kpIds: ['kp-a'] }), ctx()).interest).toBe(0.4);
  });

  it('pinIds 含 item.questionId → 1', () => {
    const c = ctx({ pinIds: new Set(['q1']) });
    expect(scoreRankItem(entry('q1'), c).interest).toBe(1);
  });

  it('pinIds 含 question.id（与 item.questionId 不同）→ 1', () => {
    const c = ctx({ pinIds: new Set(['q-canonical']) });
    const e: RankInputItem = {
      item: item('q-alias', 'review'),
      question: q({ id: 'q-canonical' }),
      state: null,
    };
    expect(scoreRankItem(e, c).interest).toBe(1);
  });

  it('pinIds 命中任一 kpId → 1', () => {
    const c = ctx({ pinIds: new Set(['kp-b']) });
    const e = entry('q1', { kpIds: ['kp-a', 'kp-b', 'kp-c'] });
    expect(scoreRankItem(e, c).interest).toBe(1);
  });

  it('pin 命中其他题的 id / 其他 kp → 0.4', () => {
    const c = ctx({ pinIds: new Set(['q-other', 'kp-other']) });
    const e = entry('q1', { kpIds: ['kp-a'] });
    expect(scoreRankItem(e, c).interest).toBe(0.4);
  });
});

describe('03 §5.1 freshness：origin=new → 1，否则 0.2', () => {
  it('new → 1', () => {
    expect(scoreRankItem({ ...entry('q1', { origin: 'new' }), state: null }, ctx()).freshness).toBe(1);
  });

  it('review/pin/search/mistake → 0.2', () => {
    for (const origin of ['review', 'pin', 'search', 'mistake'] as const) {
      const e: RankInputItem = { ...entry('q1', { origin }), state: null };
      expect(scoreRankItem(e, ctx()).freshness).toBe(0.2);
    }
  });
});

describe('03 §5.1 加权求和：finalScore = 0.45·u + 0.20·fit + 0.20·int + 0.15·fresh', () => {
  it('逐项权重可观测：仅 due 变化（u=0.25→0.5，其余固定）→ finalScore 增加 0.45×0.25=0.1125', () => {
    const base = {
      pinIds: new Set(['q1']),
      now: NOW,
      settings: SETTINGS,
    } satisfies RankContext;
    const a = entry('q1', {
      difficulty: 2,
      origin: 'review',
      state: st({ nextDueAt: new Date(NOW_MS - 12 * HOUR_MS).toISOString() }),
    });
    const b = entry('q1', {
      difficulty: 2,
      origin: 'review',
      state: st({ nextDueAt: new Date(NOW_MS - 24 * HOUR_MS).toISOString() }),
    });
    const sa = scoreRankItem(a, base);
    const sb = scoreRankItem(b, base);
    expect(sa.finalScore).toBeCloseTo(
      0.45 * 0.25 + 0.2 * 0.5 + 0.2 * 1 + 0.15 * 0.2,
      12,
    );
    expect(sb.finalScore - sa.finalScore).toBeCloseTo(0.45 * 0.25, 12);
  });

  it('全部取极值：u=1, fit=1, int=1, fresh=1 → finalScore = 1', () => {
    const e: RankInputItem = {
      item: item('q1', 'new'),
      question: q({ id: 'q1', difficulty: 3, kpIds: [] }),
      state: st({ nextDueAt: new Date(NOW_MS - 100 * HOUR_MS).toISOString() }),
    };
    const s = scoreRankItem(e, ctx({ pinIds: new Set(['q1']) }));
    expect(s.finalScore).toBeCloseTo(1, 12);
  });

  it('全部取低值：u=0, fit=0, int=0.4, fresh=0.2 → finalScore = 0.11', () => {
    const e = entry('q1', {
      difficulty: 5,
      origin: 'review',
      state: st({ nextDueAt: new Date(NOW_MS + HOUR_MS).toISOString() }),
    });
    expect(scoreRankItem(e, ctx()).finalScore).toBeCloseTo(0.11, 12);
  });
});

describe('03 §9 rank：并列 tie-break（finalScore desc → dueUrgency desc → questionId asc）', () => {
  it('finalScore 相同 → dueUrgency 高者在前（A: u=0.6 → 0.72；B: u=0.41/0.45 → 0.72）', () => {
    const a: RankInputItem = {
      item: item('qa', 'new'),
      question: q({ id: 'qa', difficulty: 2 }),
      state: null,
    };
    const dueMs = NOW_MS - (48 * HOUR_MS * 41) / 45; // u = 0.911111...
    const b = entry('qb', {
      difficulty: 3,
      origin: 'review',
      state: st({ nextDueAt: new Date(dueMs).toISOString() }),
    });
    const c = ctx({ pinIds: new Set(['qa']) });
    const sa = scoreRankItem(a, c);
    const sb = scoreRankItem(b, c);
    expect(Math.abs(sa.finalScore - sb.finalScore)).toBeLessThanOrEqual(1e-9);
    expect(sb.dueUrgency).toBeGreaterThan(sa.dueUrgency);
    // 即便输入里 A 在前、A 的 questionId 字典序更小，B 仍应排在 A 前
    const out = rankQueue([a, b], c);
    expect(out.map((e) => e.item.questionId)).toEqual(['qb', 'qa']);
  });

  it('finalScore 与 dueUrgency 都相同 → questionId 字典序 asc', () => {
    const mk = (id: string): RankInputItem => ({
      item: item(id, 'new'),
      question: q({ id, difficulty: 3 }),
      state: null,
    });
    const out = rankQueue([mk('q-c'), mk('q-a'), mk('q-b')], ctx());
    expect(out.map((e) => e.item.questionId)).toEqual(['q-a', 'q-b', 'q-c']);
  });

  it('finalScore 相同、dueUrgency 相同但兴趣不同（pin 命中率补偿）也按 questionId', () => {
    // 两条 u=0.6、fit=1、fresh=1、int=0.4，只有 questionId 不同
    const x: RankInputItem = {
      item: item('q-x', 'new'),
      question: q({ id: 'q-x', difficulty: 3 }),
      state: null,
    };
    const y: RankInputItem = {
      item: item('q-y', 'new'),
      question: q({ id: 'q-y', difficulty: 3 }),
      state: null,
    };
    const out = rankQueue([y, x], ctx());
    expect(out.map((e) => e.item.questionId)).toEqual(['q-x', 'q-y']);
  });
});

describe('03 §5 rank 补充：空输入与入参不变性', () => {
  it('空数组 → []', () => {
    expect(rankQueue([], ctx())).toEqual([]);
  });

  it('排序稳定：同分同 due 同 questionId 的两条保持原相对顺序', () => {
    const e1: RankInputItem = {
      item: { ...item('q-same', 'new'), queueItemId: 'qi-1' },
      question: q({ id: 'q-same', difficulty: 3 }),
      state: null,
    };
    const e2: RankInputItem = {
      item: { ...item('q-same', 'new'), queueItemId: 'qi-2' },
      question: q({ id: 'q-same', difficulty: 3 }),
      state: null,
    };
    const out = rankQueue([e1, e2], ctx());
    expect(out.map((e) => e.item.queueItemId)).toEqual(['qi-1', 'qi-2']);
  });

  it('rankQueue 不修改 entry.question / entry.state 对象', () => {
    const e = entry('q1', {
      state: st({ nextDueAt: new Date(NOW_MS - 24 * HOUR_MS).toISOString() }),
      difficulty: 2,
    });
    const snapshot = JSON.parse(JSON.stringify(e)) as RankInputItem;
    rankQueue([e], ctx({ pinIds: new Set(['q1']) }));
    expect(e).toEqual(snapshot);
  });

  it('settings 变化不影响分数（当前权重固定，仅由 ctx.now / pinIds 影响）', () => {
    const e = entry('q1', {
      state: st({ nextDueAt: new Date(NOW_MS - 24 * HOUR_MS).toISOString() }),
    });
    const a = scoreRankItem(e, ctx({ settings: { ...SETTINGS, newRatio: 0.9 } }));
    const b = scoreRankItem(e, ctx({ settings: { ...SETTINGS, newRatio: 0.1 } }));
    expect(a).toEqual(b);
  });
});
