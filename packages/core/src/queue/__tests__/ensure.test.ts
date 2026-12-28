import { describe, expect, it } from 'vitest';
import type {
  CardStateDTO,
  QueueOrigin,
  SettingsDTO,
  SubjectId,
} from '@accounting/contracts';
import { DEFAULT_SETTINGS } from '@accounting/contracts';
import {
  ensureDailyQueue,
  ensureQueue,
  type EnsureQueueInput,
  type QueueCandidate,
  type QueueItem,
} from '../ensure';

const NOW = new Date('2026-12-28T02:00:00.000Z'); // 北京 2026-12-28 10:00
const NOW_MS = NOW.getTime();
const DAY = '2026-12-28';
const EARLIER_TODAY = '2026-12-28T01:00:00.000Z';
const LATE_YESTERDAY = '2026-12-27T16:00:00.000Z';

const SUBJECT: SubjectId = 'accounting';

function settings(over: Partial<SettingsDTO> = {}): SettingsDTO {
  return {
    ...DEFAULT_SETTINGS,
    recallMode: false,
    dailyCap: 10,
    newRatio: 0.4,
    ...over,
  };
}

function qi(
  id: string,
  questionId: string,
  origin: QueueOrigin,
  createdAt: string,
  extra: Partial<QueueItem> = {},
): QueueItem {
  return {
    queueItemId: id,
    id,
    questionId,
    origin,
    dayKey: DAY,
    status: 'pending',
    position: 0,
    createdAt,
    ...extra,
  } as QueueItem;
}

function cand(questionId: string, over: Partial<QueueCandidate> = {}): QueueCandidate {
  return {
    questionId,
    subject: SUBJECT,
    difficulty: 3,
    examWeight: 0.5,
    kpIds: [],
    ...over,
  };
}

function st(over: Partial<CardStateDTO> = {}): CardStateDTO {
  return {
    state: 2,
    stability: 2,
    difficulty: 5,
    reps: 1,
    lapses: 0,
    nextDueAt: '2026-12-27T16:00:00.000Z',
    lastReviewAt: '2026-12-26T02:00:00.000Z',
    elapsedDays: 1,
    scheduledDays: 1,
    lastRating: 3,
    ...over,
  };
}

function input(over: Partial<EnsureQueueInput> = {}): EnsureQueueInput {
  return {
    dayKey: DAY,
    settings: settings(),
    pending: [],
    todayItems: [],
    answeredTodayQuestionIds: [],
    states: {},
    candidates: [],
    now: NOW,
    ...over,
  };
}

describe('E1 预算：budget = cap − 自动 pending 数（origin=review|new 才计数）', () => {
  it('无 pending 时 budget = dailyCap', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 3, newRatio: 1 }),
        candidates: [cand('q1'), cand('q2'), cand('q3'), cand('q4')],
      }),
    );
    // newBudget = min(floor(3*1), 3) = 3
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q1', 'q2', 'q3']);
  });

  it('自动 pending 占用预算：cap=5、2 条 review pending → 只剩 3 个名额', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 5, newRatio: 1 }),
        pending: [
          qi('p1', 'x1', 'review', EARLIER_TODAY),
          qi('p2', 'x2', 'new', EARLIER_TODAY),
        ],
        candidates: [cand('q1'), cand('q2'), cand('q3'), cand('q4'), cand('q5')],
      }),
    );
    expect(res.toEvict).toEqual([]);
    expect(res.toInsert.length).toBe(3);
  });

  it('pin/search/mistake 类型的 pending 不占自动预算', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 5, newRatio: 1 }),
        pending: [
          qi('p1', 'x1', 'pin', EARLIER_TODAY),
          qi('p2', 'x2', 'search', EARLIER_TODAY),
          qi('p3', 'x3', 'mistake', EARLIER_TODAY),
          qi('p4', 'x4', 'review', EARLIER_TODAY),
        ],
        candidates: [cand('q1'), cand('q2'), cand('q3'), cand('q4'), cand('q5')],
      }),
    );
    // cap 5 - auto(1 review) = 4
    expect(res.toEvict).toEqual([]);
    expect(res.toInsert.length).toBe(4);
  });

  it('非 pending 状态（done/evicted/skipped）不占预算', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 3, newRatio: 1 }),
        todayItems: [
          qi('p1', 'x1', 'review', EARLIER_TODAY, { status: 'done' }),
          qi('p2', 'x2', 'new', EARLIER_TODAY, { status: 'skipped' }),
          qi('p3', 'x3', 'new', EARLIER_TODAY, { status: 'evicted' }),
        ],
        candidates: [cand('q1'), cand('q2'), cand('q3'), cand('q4')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q1', 'q2', 'q3']);
  });

  it('设置里 dailyCap=1、newRatio=0.4 → newBudget = floor(0.4) = 0（默认新题占比下小 cap 不出新题）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, newRatio: 0.4 }),
        candidates: [cand('q1')],
      }),
    );
    expect(res.toInsert).toEqual([]);
  });

  it('cap * newRatio 浮点误差：dailyCap=10、newRatio=0.3 → newBudget = 3 而非 2（floor(3.0000000000000004)）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0.3 }),
        candidates: [cand('q1'), cand('q2'), cand('q3'), cand('q4')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q1', 'q2', 'q3']);
  });
});

describe('E2 淘汰：recallMode=false 且 budget<0 时淘汰最早 created_at asc,id asc 的前 over 条', () => {
  it('超预算 over 条：淘汰 createdAt 最早的 over 条（recallMode=false）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 2, recallMode: false }),
        pending: [
          qi('p-late', 'x3', 'review', '2026-12-28T01:50:00.000Z'),
          qi('p-early', 'x1', 'review', '2026-12-28T01:00:00.000Z'),
          qi('p-mid', 'x2', 'new', '2026-12-28T01:20:00.000Z'),
        ],
      }),
    );
    expect(res.toEvict).toEqual(['p-early']);
    expect(res.toInsert).toEqual([]);
  });

  it('createdAt 相同按队列项 id 字典序淘汰', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 2, recallMode: false }),
        pending: [
          qi('b', 'x2', 'review', '2026-12-28T01:00:00.000Z'),
          qi('a', 'x1', 'new', '2026-12-28T01:00:00.000Z'),
          qi('c', 'x3', 'review', '2026-12-28T01:00:00.000Z'),
        ],
      }),
    );
    expect(res.toEvict).toEqual(['a']);
  });

  it('超预算 3 条时淘汰最早 3 条，且不包含 pin/search/mistake 项', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, recallMode: false }),
        pending: [
          qi('pin1', 'x0', 'pin', '2026-12-28T00:00:00.000Z'),
          qi('r1', 'x1', 'review', '2026-12-28T01:00:00.000Z'),
          qi('r2', 'x2', 'review', '2026-12-28T01:01:00.000Z'),
          qi('n3', 'x3', 'new', '2026-12-28T01:02:00.000Z'),
          qi('n4', 'x4', 'new', '2026-12-28T01:03:00.000Z'),
        ],
      }),
    );
    // autoPending=4，budget=1-4=-3 → over=3 → 淘汰最早 3 条
    expect(res.toEvict).toEqual(['r1', 'r2', 'n3']);
  });

  it('未超预算（budget=0 恰好等于 cap）不淘汰', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 2, recallMode: false }),
        pending: [
          qi('p1', 'x1', 'review', EARLIER_TODAY),
          qi('p2', 'x2', 'new', EARLIER_TODAY),
        ],
      }),
    );
    expect(res.toEvict).toEqual([]);
    expect(res.toInsert).toEqual([]);
  });

  it('recallMode=false 且 budget<0：淘汰后预算归零，本次不插入任何题', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, newRatio: 1, recallMode: false }),
        pending: [qi('p1', 'x1', 'review', EARLIER_TODAY), qi('p2', 'x2', 'review', EARLIER_TODAY)],
        candidates: [cand('q1'), cand('q2')],
      }),
    );
    expect(res.toEvict).toEqual(['p1']);
    expect(res.toInsert).toEqual([]);
  });
});

describe('E3 排除集：todayItems ∪ pending ∪ answeredTodayQuestionIds', () => {
  it('todayItems 中的 questionId 不再入队（即使已 done）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 5, newRatio: 1 }),
        todayItems: [qi('t1', 'q-done', 'review', EARLIER_TODAY, { status: 'done' })],
        candidates: [cand('q-done'), cand('q-fresh')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-fresh']);
  });

  it('pending 中的 questionId 不再入队（跨日 carryover 不重复）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 5, newRatio: 1 }),
        pending: [qi('p1', 'q-pending', 'review', LATE_YESTERDAY, { dayKey: '2026-12-27' })],
        candidates: [cand('q-pending'), cand('q-fresh')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-fresh']);
  });

  it('answeredTodayQuestionIds 不再入队（今日已答）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 5, newRatio: 1 }),
        answeredTodayQuestionIds: ['q-answered'],
        candidates: [cand('q-answered'), cand('q-fresh')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-fresh']);
  });

  it('被淘汰项（仍在 pending 入参中）也不得在同一次调用中被重新插入', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, newRatio: 1, recallMode: false }),
        pending: [
          qi('p-old', 'q-old', 'review', EARLIER_TODAY),
          qi('p-old2', 'q-old2', 'review', EARLIER_TODAY),
        ],
        candidates: [cand('q-old'), cand('q-old2')],
      }),
    );
    expect(res.toEvict).toEqual(['p-old']);
    expect(res.toInsert).toEqual([]);
  });
});

describe('E4 到期复习题：state∈{1,2,3} 且 nextDueAt<=now，排序 nextDueAt asc → examWeight desc → questionId asc', () => {
  it('state=0 或缺 state 的题不进 review', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [cand('q-new-state'), cand('q-zero-state')],
        states: {
          'q-zero-state': st({ state: 0, nextDueAt: EARLIER_TODAY }),
        },
      }),
    );
    expect(res.toInsert).toEqual([]);
  });

  it('nextDueAt 晚于 now 的题不进 review（未到期）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [cand('q-future')],
        states: { 'q-future': st({ nextDueAt: '2026-12-28T02:00:00.001Z' }) },
      }),
    );
    expect(res.toInsert).toEqual([]);
  });

  it('nextDueAt 恰等于 now 视为到期（<=）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [cand('q-eq')],
        states: { 'q-eq': st({ nextDueAt: NOW.toISOString() }) },
      }),
    );
    expect(res.toInsert).toEqual([
      { questionId: 'q-eq', origin: 'review', priority: 0 },
    ]);
  });

  it('state 1/2/3 均视为到期复习（state=3 Relearning 也进）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [cand('q-s1'), cand('q-s2'), cand('q-s3')],
        states: {
          'q-s1': st({ state: 1, nextDueAt: '2026-12-28T01:03:00.000Z' }),
          'q-s2': st({ state: 2, nextDueAt: '2026-12-28T01:02:00.000Z' }),
          'q-s3': st({ state: 3, nextDueAt: '2026-12-28T01:01:00.000Z' }),
        },
      }),
    );
    // 纯按 nextDueAt asc
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-s3', 'q-s2', 'q-s1']);
  });

  it('排序：nextDueAt asc 优先于 examWeight', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [cand('q-later', { examWeight: 1 }), cand('q-earlier', { examWeight: 0.1 })],
        states: {
          'q-later': st({ nextDueAt: '2026-12-28T01:30:00.000Z' }),
          'q-earlier': st({ nextDueAt: '2026-12-27T16:00:00.000Z' }),
        },
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-earlier', 'q-later']);
  });

  it('nextDueAt 相同按 examWeight desc，再按 questionId asc', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [
          cand('q-b', { examWeight: 0.7 }),
          cand('q-a', { examWeight: 0.7 }),
          cand('q-low', { examWeight: 0.2 }),
          cand('q-high', { examWeight: 0.9 }),
        ],
        states: {
          'q-b': st({ nextDueAt: due }),
          'q-a': st({ nextDueAt: due }),
          'q-low': st({ nextDueAt: due }),
          'q-high': st({ nextDueAt: due }),
        },
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-high', 'q-a', 'q-b', 'q-low']);
  });

  it('examWeight 浮点比较用 EPS：0.7 与 0.7000000001 视为并列，按 questionId asc', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0 }),
        candidates: [
          cand('q-z', { examWeight: 0.7000000001 }),
          cand('q-a', { examWeight: 0.7 }),
        ],
        states: {
          'q-z': st({ nextDueAt: due }),
          'q-a': st({ nextDueAt: due }),
        },
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-a', 'q-z']);
  });

  it('dueTake = min(due.length, max(0,budget))：预算 1 只取排序最前 1 条', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, newRatio: 0.4 }),
        candidates: [cand('q-b'), cand('q-a')],
        states: { 'q-b': st({ nextDueAt: due }), 'q-a': st({ nextDueAt: due }) },
      }),
    );
    expect(res.toInsert).toEqual([{ questionId: 'q-a', origin: 'review', priority: 0 }]);
  });
});

describe('E5 新题：state 不存在或 state=0，排序 examWeight desc → difficulty asc → questionId asc', () => {
  it('state=0 视为新题，state 不存在也视为新题', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [cand('q-zero'), cand('q-missing')],
        states: { 'q-zero': st({ state: 0, nextDueAt: null }) },
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-missing', 'q-zero']);
  });

  it('排序：examWeight desc', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [cand('q-low', { examWeight: 0.2 }), cand('q-high', { examWeight: 0.9 })],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-high', 'q-low']);
  });

  it('examWeight 相同按 difficulty asc', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [
          cand('q-hard', { examWeight: 0.5, difficulty: 5 }),
          cand('q-easy', { examWeight: 0.5, difficulty: 1 }),
        ],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-easy', 'q-hard']);
  });

  it('examWeight 与 difficulty 都相同按 questionId asc', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [cand('q-b'), cand('q-a'), cand('q-c')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-a', 'q-b', 'q-c']);
  });

  it('newBudget = min(floor(cap*newRatio), max(0, budget-dueTake))：到期题先占预算', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0.5 }),
        candidates: [cand('q-due'), cand('n1'), cand('n2'), cand('n3'), cand('n4'), cand('n5'), cand('n6')],
        states: { 'q-due': st({ nextDueAt: '2026-12-27T16:00:00.000Z' }) },
      }),
    );
    // budget=10, dueTake=1 → newBudget=min(5, 9)=5
    expect(res.toInsert.map((i) => i.questionId)).toEqual([
      'q-due',
      'n1',
      'n2',
      'n3',
      'n4',
      'n5',
    ]);
  });

  it('到期题多于 budget 时 newBudget=0，不插入新题', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 2, newRatio: 0.5 }),
        candidates: [cand('q-due1'), cand('q-due2'), cand('n1')],
        states: {
          'q-due1': st({ nextDueAt: due }),
          'q-due2': st({ nextDueAt: due }),
        },
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['q-due1', 'q-due2']);
  });

  it('newC 长度不足时 newTake = newC.length', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [cand('n1'), cand('n2')],
      }),
    );
    expect(res.toInsert).toHaveLength(2);
  });
});

describe('E6 插入顺序：review 在前、new 在后，priority 为各自列表内序号（从 0 起）', () => {
  it('review 的 priority 0.. 与 new 的 priority 0.. 各自从 0 起', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 1 }),
        candidates: [cand('n-b'), cand('n-a'), cand('r-b'), cand('r-a')],
        states: {
          'r-a': st({ nextDueAt: due }),
          'r-b': st({ nextDueAt: due }),
        },
      }),
    );
    expect(res.toInsert).toEqual([
      { questionId: 'r-a', origin: 'review', priority: 0 },
      { questionId: 'r-b', origin: 'review', priority: 1 },
      { questionId: 'n-a', origin: 'new', priority: 0 },
      { questionId: 'n-b', origin: 'new', priority: 1 },
    ]);
  });
});

describe('E7 幂等性：已插 / 已排的题进入排除集，重跑为空', () => {
  it('重跑（把 out.toInsert 与 out.toEvict 应用进 pending/todayItems）→ toInsert=[]、toEvict=[]', () => {
    const due = '2026-12-27T16:00:00.000Z';
    const base = input({
      settings: settings({ dailyCap: 2, newRatio: 0.5, recallMode: false }),
      candidates: [cand('q-due'), cand('n1'), cand('n2'), cand('n3')],
      states: { 'q-due': st({ nextDueAt: due }) },
    });
    const first = ensureQueue(base);
    // budget=2：due 先占 1 → newBudget=min(floor(2*.5)=1, 1)=1 → 插 1 条 new；首轮后名额用尽
    expect(first.toInsert.map((i) => i.questionId)).toEqual(['q-due', 'n1']);
    expect(first.toEvict).toEqual([]);

    const applied: QueueItem[] = [
      ...base.pending,
      ...first.toInsert.map((ins, idx) =>
        qi(`new-${idx}`, ins.questionId, ins.origin, NOW.toISOString()),
      ),
    ];
    const second = ensureQueue({ ...base, pending: applied });
    expect(second.toInsert).toEqual([]);
    expect(second.toEvict).toEqual([]);
  });

  it('重跑（应用淘汰结果）同样幂等', () => {
    const base = input({
      settings: settings({ dailyCap: 1, newRatio: 0.5, recallMode: false }),
      pending: [
        qi('p1', 'x1', 'review', EARLIER_TODAY),
        qi('p2', 'x2', 'review', '2026-12-28T01:05:00.000Z'),
      ],
    });
    const first = ensureQueue(base);
    expect(first.toEvict).toEqual(['p1']);
    const remaining = base.pending.filter((p) => !first.toEvict.includes(p.id));
    const second = ensureQueue({ ...base, pending: remaining });
    expect(second.toInsert).toEqual([]);
    expect(second.toEvict).toEqual([]);
  });

  it('仅切换时间 now 不动输入 → 结果与之前一致（纯函数）', () => {
    const base = input({
      settings: settings({ dailyCap: 5, newRatio: 1 }),
      candidates: [cand('q1'), cand('q2')],
    });
    const a = ensureQueue(base);
    const b = ensureQueue(base);
    expect(b).toEqual(a);
    expect(b).not.toBe(a);
  });
});

describe('E5 每日新题配额：floor(C*newRatio) 是当日总量（I-07 重复调用不追加新题）', () => {
  const mk = (i: number) => cand(`n${String(i + 1).padStart(2, '0')}`);

  it('首轮已入 pending 但未满 cap 时，重复调用不再追加新题', () => {
    const candidates = Array.from({ length: 10 }, (_, i) => mk(i));
    const base = input({ settings: settings({ dailyCap: 10, newRatio: 0.4 }), candidates });
    const first = ensureQueue(base);
    expect(first.toInsert.map((i) => i.questionId)).toEqual(['n01', 'n02', 'n03', 'n04']);

    const appliedPending = first.toInsert.map((ins) =>
      qi(`p-${ins.questionId}`, ins.questionId, ins.origin, NOW.toISOString()),
    );
    const second = ensureQueue({
      ...base,
      pending: appliedPending,
      todayItems: appliedPending.map((item) => ({ ...item })),
    });
    expect(second.toInsert).toEqual([]);
  });

  it('今日已答（done）的新题仍占当日 new 配额；到期复习不受 new 配额影响', () => {
    const doneNew = ['d1', 'd2', 'd3', 'd4'].map((id) =>
      qi(`t-${id}`, id, 'new', EARLIER_TODAY, { status: 'done' }),
    );
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0.4 }),
        todayItems: doneNew,
        states: { 'q-due': st({ nextDueAt: EARLIER_TODAY }) },
        candidates: [cand('q-due'), cand('n-fresh')],
      }),
    );
    expect(res.toInsert).toEqual([{ questionId: 'q-due', origin: 'review', priority: 0 }]);
  });

  it('跳过 / 淘汰的新题不占当日 new 配额（可补位，仍受 cap 预算约束）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0.4 }),
        todayItems: [
          qi('t1', 'x1', 'new', EARLIER_TODAY, { status: 'skipped' }),
          qi('t2', 'x2', 'new', EARLIER_TODAY, { status: 'evicted' }),
        ],
        candidates: [cand('n01'), cand('n02'), cand('n03'), cand('n04'), cand('n05')],
      }),
    );
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['n01', 'n02', 'n03', 'n04']);
  });

  it('due 先占 budget，再从剩余 new 配额里取：quota = floor(C*newRatio) − 今日未放弃的 new', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 10, newRatio: 0.4 }),
        pending: [
          qi('p1', 'n00', 'new', EARLIER_TODAY),
          qi('p2', 'n000', 'new', EARLIER_TODAY),
        ],
        todayItems: [
          qi('p1', 'n00', 'new', EARLIER_TODAY),
          qi('p2', 'n000', 'new', EARLIER_TODAY),
        ],
        states: { 'q-due': st({ nextDueAt: EARLIER_TODAY }) },
        candidates: [cand('q-due'), cand('n01'), cand('n02'), cand('n03'), cand('n04')],
      }),
    );
    expect(res.toInsert).toEqual([
      { questionId: 'q-due', origin: 'review', priority: 0 },
      { questionId: 'n01', origin: 'new', priority: 0 },
      { questionId: 'n02', origin: 'new', priority: 1 },
    ]);
  });
});

describe('03 §4 补充：跨日 carryover、淘汰后又到期、ensureDailyQueue 别名', () => {
  it('跨日 carryover 的昨日 pending 仍占预算且不计入今日已入队', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 3, newRatio: 1 }),
        pending: [qi('p1', 'y1', 'review', LATE_YESTERDAY, { dayKey: '2026-12-27' })],
        candidates: [cand('y1'), cand('y2'), cand('y3'), cand('y4')],
      }),
    );
    // budget = 3-1 = 2；y1 在 pending 排除集；取 y2、y3
    expect(res.toInsert.map((i) => i.questionId)).toEqual(['y2', 'y3']);
  });

  it('被淘汰的题若状态已到期，同一次调用仍不重复插入（排除集含 pending）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, newRatio: 1, recallMode: false }),
        pending: [
          qi('p-old', 'q-old', 'review', EARLIER_TODAY),
          qi('p-new', 'q-new', 'review', '2026-12-28T01:10:00.000Z'),
        ],
        candidates: [cand('q-old'), cand('q-new')],
        states: {
          'q-old': st({ nextDueAt: '2026-12-27T16:00:00.000Z' }),
          'q-new': st({ nextDueAt: '2026-12-27T16:00:00.000Z' }),
        },
      }),
    );
    // budget = 1-2 = -1 → over=1 → 淘汰 p-old，budget=0
    expect(res.toEvict).toEqual(['p-old']);
    expect(res.toInsert).toEqual([]);
  });

  it('ensureDailyQueue 与 ensureQueue 行为一致', () => {
    const base = input({
      settings: settings({ dailyCap: 5, newRatio: 1 }),
      candidates: [cand('q1'), cand('q2')],
    });
    expect(ensureDailyQueue(base)).toEqual(ensureQueue(base));
  });

  it('now 早于 pending 创建时间不影响淘汰排序（只看 createdAt）', () => {
    const res = ensureQueue(
      input({
        settings: settings({ dailyCap: 1, recallMode: false }),
        pending: [
          qi('p1', 'x1', 'review', '2026-12-29T00:00:00.000Z'),
          qi('p2', 'x2', 'review', '2026-12-30T00:00:00.000Z'),
        ],
      }),
    );
    // budget = 1-2 = -1 → 淘汰 createdAt 最早的 p1
    expect(res.toEvict).toEqual(['p1']);
  });
});
