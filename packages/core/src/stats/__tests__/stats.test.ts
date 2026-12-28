import { describe, expect, it } from 'vitest';
import {
  EPSILON,
  aggregateErrorByKp,
  calcStreakDays,
  errorRateByQuestion,
  examHoldRate7d,
  recentRepeatSearches,
  summarizeWeek,
  type ReviewLog,
  type SearchLog,
  type StudyTimeDaily,
} from '../index';

function daily(dayKey: string, over: Partial<StudyTimeDaily> = {}): StudyTimeDaily {
  return { dayKey, activeMs: 0, questionMs: 0, answered: 0, correct: 0, ...over };
}

describe('03 §9 stats.calcStreakDays：今日未学不清零、连续天数与断档', () => {
  it('今日已学 + 昨日 + 前日 → 3', () => {
    expect(
      calcStreakDays(['2026-12-26', '2026-12-27', '2026-12-28'], '2026-12-28'),
    ).toBe(3);
  });

  it('今日未学但昨日已学 → 从昨日往前数（不清零）：昨日 + 前日 → 2', () => {
    expect(calcStreakDays(['2026-12-26', '2026-12-27'], '2026-12-28')).toBe(2);
  });

  it('今日与昨日都未学 → 0', () => {
    expect(calcStreakDays(['2026-12-25', '2026-12-26'], '2026-12-28')).toBe(0);
  });

  it('只在今日学过 → 1；只在昨日学过 → 1', () => {
    expect(calcStreakDays(['2026-12-28'], '2026-12-28')).toBe(1);
    expect(calcStreakDays(['2026-12-27'], '2026-12-28')).toBe(1);
  });

  it('断档：今日、昨日有，前天（12-26）无，大前天（12-25）有 → 2（不跨过缺口）', () => {
    expect(
      calcStreakDays(['2026-12-25', '2026-12-27', '2026-12-28'], '2026-12-28'),
    ).toBe(2);
  });

  it('重复 dayKey 不重复计数', () => {
    expect(
      calcStreakDays(
        ['2026-12-27', '2026-12-27', '2026-12-28', '2026-12-28', '2026-12-28'],
        '2026-12-28',
      ),
    ).toBe(2);
  });

  it('空数组 → 0；乱序输入结果一致', () => {
    expect(calcStreakDays([], '2026-12-28')).toBe(0);
    expect(
      calcStreakDays(['2026-12-28', '2026-12-26', '2026-12-27'], '2026-12-28'),
    ).toBe(3);
  });

  it('跨月/跨年：today=2027-01-01，已学 2026-12-30、2026-12-31 → 2；已学含 2027-01-01 → 3', () => {
    expect(calcStreakDays(['2026-12-30', '2026-12-31'], '2027-01-01')).toBe(2);
    expect(
      calcStreakDays(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'),
    ).toBe(3);
  });

  it('跨闰年 2 月：today=2028-03-01，已学 2028-02-29、2028-02-28 → 2', () => {
    expect(calcStreakDays(['2028-02-28', '2028-02-29'], '2028-03-01')).toBe(2);
  });
});

describe('03 §9 stats.summarizeWeek：ISO 周窗口、缺失日补 0、totals 求和', () => {
  it('ISO 周窗口：2026-12-31（周四）→ 2026-12-28（周一）~ 2027-01-03（周日），7 天', () => {
    const res = summarizeWeek([], '2026-12-31');
    expect(res.fromDayKey).toBe('2026-12-28');
    expect(res.toDayKey).toBe('2027-01-03');
    expect(res.days.map((d) => d.dayKey)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  it('缺失日补 0（四字段全 0），并保持 7 天升序', () => {
    const res = summarizeWeek(
      [daily('2026-12-28', { activeMs: 1000, questionMs: 500, answered: 2, correct: 1 })],
      '2026-12-31',
    );
    expect(res.days).toHaveLength(7);
    expect(res.days[0]).toEqual({
      dayKey: '2026-12-28',
      activeMs: 1000,
      questionMs: 500,
      answered: 2,
      correct: 1,
    });
    expect(res.days[1]).toEqual({
      dayKey: '2026-12-29',
      activeMs: 0,
      questionMs: 0,
      answered: 0,
      correct: 0,
    });
  });

  it('同 dayKey 多条记录合并累加', () => {
    const res = summarizeWeek(
      [
        daily('2026-12-29', { activeMs: 100, questionMs: 10, answered: 1, correct: 1 }),
        daily('2026-12-29', { activeMs: 200, questionMs: 20, answered: 2, correct: 1 }),
      ],
      '2026-12-31',
    );
    const merged = res.days.find((d) => d.dayKey === '2026-12-29');
    expect(merged).toEqual({
      dayKey: '2026-12-29',
      activeMs: 300,
      questionMs: 30,
      answered: 3,
      correct: 2,
    });
  });

  it('totals = 7 天之和（仅窗口内），窗口外记录被忽略', () => {
    const res = summarizeWeek(
      [
        daily('2026-12-27', { activeMs: 9999, questionMs: 9999, answered: 99, correct: 99 }), // 上周日
        daily('2026-12-28', { activeMs: 100, questionMs: 10, answered: 1, correct: 1 }),
        daily('2027-01-03', { activeMs: 200, questionMs: 20, answered: 2, correct: 2 }),
        daily('2027-01-04', { activeMs: 8888, questionMs: 8888, answered: 88, correct: 88 }), // 下周一
      ],
      '2026-12-31',
    );
    expect(res.totals).toEqual({
      activeMs: 300,
      questionMs: 30,
      answered: 3,
      correct: 3,
    });
    // 通过 dayKey 传周内任意一天（周三）得到同一窗口
    const mid = summarizeWeek([], '2026-12-30');
    expect(mid.fromDayKey).toBe('2026-12-28');
    expect(mid.toDayKey).toBe('2027-01-03');
  });

  it('周日的 dayKey 仍属于同一周；周一的 dayKey 开启新一周', () => {
    const sunday = summarizeWeek([], '2027-01-03');
    expect(sunday.fromDayKey).toBe('2026-12-28');
    expect(sunday.toDayKey).toBe('2027-01-03');
    const monday = summarizeWeek([], '2027-01-04');
    expect(monday.fromDayKey).toBe('2027-01-04');
    expect(monday.toDayKey).toBe('2027-01-10');
  });

  it('不修改入参数组及元素对象', () => {
    const input = [daily('2026-12-29', { activeMs: 1 }), daily('2026-12-29', { activeMs: 2 })];
    const snapshot = JSON.parse(JSON.stringify(input)) as StudyTimeDaily[];
    summarizeWeek(input, '2026-12-31');
    expect(input).toEqual(snapshot);
  });
});

describe('03 §9 stats.errorRateByQuestion：errorRate=wrong/attempts、round 3、排序与跳过', () => {
  it('errorRate 保留 3 位小数并按 errorRate desc 排序', () => {
    const res = errorRateByQuestion([
      { questionId: 'q1', attempts: 4, wrong: 2 }, // 0.5
      { questionId: 'q2', attempts: 4, wrong: 1 }, // 0.25
      { questionId: 'q3', attempts: 3, wrong: 1 }, // 0.333
      { questionId: 'q4', attempts: 2, wrong: 2 }, // 1
      { questionId: 'q5', attempts: 3, wrong: 2 }, // 0.667
      { questionId: 'q6', attempts: 5, wrong: 0 }, // 0
    ]);
    expect(res).toEqual([
      { questionId: 'q4', errorRate: 1 },
      { questionId: 'q5', errorRate: 0.667 },
      { questionId: 'q1', errorRate: 0.5 },
      { questionId: 'q3', errorRate: 0.333 },
      { questionId: 'q2', errorRate: 0.25 },
      { questionId: 'q6', errorRate: 0 },
    ]);
  });

  it('attempts=0 或负数跳过；空输入 → []', () => {
    const res = errorRateByQuestion([
      { questionId: 'q0', attempts: 0, wrong: 0 },
      { questionId: 'q-neg', attempts: -1, wrong: 1 },
      { questionId: 'q1', attempts: 1, wrong: 1 },
    ]);
    expect(res).toEqual([{ questionId: 'q1', errorRate: 1 }]);
    expect(errorRateByQuestion([])).toEqual([]);
  });

  it('并列（原始比率相同）按 questionId asc', () => {
    const res = errorRateByQuestion([
      { questionId: 'q-b', attempts: 2, wrong: 1 },
      { questionId: 'q-a', attempts: 4, wrong: 2 },
      { questionId: 'q-c', attempts: 6, wrong: 3 },
    ]);
    expect(res.map((r) => r.questionId)).toEqual(['q-a', 'q-b', 'q-c']);
    res.forEach((r) => expect(r.errorRate).toBe(0.5));
  });

  it('排序用未舍入的原始比率：0.3334 排在 1/3 前（两者都舍入到 0.333）', () => {
    const res = errorRateByQuestion([
      { questionId: 'q-a', attempts: 3, wrong: 1 }, // 0.33333…
      { questionId: 'q-b', attempts: 10000, wrong: 3334 }, // 0.3334
    ]);
    expect(res.map((r) => r.questionId)).toEqual(['q-b', 'q-a']);
    expect(res[0].errorRate).toBe(0.333);
    expect(res[1].errorRate).toBe(0.333);
  });

  it('四舍五入边界：2/3 → 0.667，1/8 → 0.125，1/6 → 0.167', () => {
    const res = errorRateByQuestion([
      { questionId: 'q1', attempts: 3, wrong: 2 },
      { questionId: 'q2', attempts: 8, wrong: 1 },
      { questionId: 'q3', attempts: 6, wrong: 1 },
    ]);
    expect(res.map((r) => r.errorRate)).toEqual([0.125, 0.167, 0.667].sort((a, b) => a - b).reverse());
  });
});

describe('03 §9 stats.aggregateErrorByKp：按 KP 聚合、多 KP 去重、排序、取前 10', () => {
  it('一题多 KP 各计一次；同题重复 kpId 去重', () => {
    const kpMap: Record<string, string[]> = {
      q1: ['kp-a', 'kp-b'],
      q2: ['kp-b', 'kp-b'],
    };
    const res = aggregateErrorByKp(
      [
        { questionId: 'q1', attempts: 4, wrong: 2 },
        { questionId: 'q2', attempts: 2, wrong: 2 },
      ],
      (id) => kpMap[id] ?? [],
    );
    // kp-b: 6 次 4 错 → 0.667；kp-a: 4 次 2 错 → 0.5
    expect(res).toEqual([
      { kpId: 'kp-b', kpAttempts: 6, kpWrong: 4, errorRate: 0.667 },
      { kpId: 'kp-a', kpAttempts: 4, kpWrong: 2, errorRate: 0.5 },
    ]);
  });

  it('attempts<=0 的行不参与；kpOf 返回空数组的题不产生 KP 行', () => {
    const res = aggregateErrorByKp(
      [
        { questionId: 'q0', attempts: 0, wrong: 0 },
        { questionId: 'q1', attempts: 2, wrong: 1 },
        { questionId: 'q2', attempts: 3, wrong: 3 },
      ],
      (id) => (id === 'q1' ? ['kp-a'] : id === 'q2' ? [] : ['kp-ignored']),
    );
    expect(res).toEqual([{ kpId: 'kp-a', kpAttempts: 2, kpWrong: 1, errorRate: 0.5 }]);
  });

  it('排序：errorRate desc → kpAttempts desc → kpId asc', () => {
    const kpMap: Record<string, string[]> = {
      q1: ['kp-low'],
      q2: ['kp-high'],
      q3: ['kp-tie-a'],
      q4: ['kp-tie-b'],
    };
    const res = aggregateErrorByKp(
      [
        { questionId: 'q1', attempts: 10, wrong: 1 }, // kp-low 0.1
        { questionId: 'q2', attempts: 2, wrong: 2 }, // kp-high 1
        { questionId: 'q3', attempts: 4, wrong: 2 }, // 0.5 / 4 次
        { questionId: 'q4', attempts: 2, wrong: 1 }, // 0.5 / 2 次
      ],
      (id) => kpMap[id] ?? [],
    );
    expect(res.map((r) => r.kpId)).toEqual(['kp-high', 'kp-tie-a', 'kp-tie-b', 'kp-low']);
  });

  it('同 errorRate 且同 kpAttempts 时按 kpId asc', () => {
    const kpMap: Record<string, string[]> = {
      q1: ['kp-z'],
      q2: ['kp-a'],
    };
    const res = aggregateErrorByKp(
      [
        { questionId: 'q1', attempts: 2, wrong: 1 },
        { questionId: 'q2', attempts: 2, wrong: 1 },
      ],
      (id) => kpMap[id] ?? [],
    );
    expect(res.map((r) => r.kpId)).toEqual(['kp-a', 'kp-z']);
  });

  it('errorRate 保留 3 位小数：1/3 → 0.333，2/3 → 0.667', () => {
    const kpMap: Record<string, string[]> = {
      q1: ['kp-one'],
      q2: ['kp-two'],
    };
    const res = aggregateErrorByKp(
      [
        { questionId: 'q1', attempts: 3, wrong: 1 },
        { questionId: 'q2', attempts: 3, wrong: 2 },
      ],
      (id) => kpMap[id] ?? [],
    );
    expect(res).toEqual([
      { kpId: 'kp-two', kpAttempts: 3, kpWrong: 2, errorRate: 0.667 },
      { kpId: 'kp-one', kpAttempts: 3, kpWrong: 1, errorRate: 0.333 },
    ]);
  });

  it('结果按 errorRate desc 取前 10（12 个 KP 只返回前 10）', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      questionId: `q-${String(i).padStart(2, '0')}`,
      attempts: 100,
      wrong: i + 1, // 0.01 .. 0.12
    }));
    const res = aggregateErrorByKp(rows, (id) => [`kp-${id}`]);
    expect(res).toHaveLength(10);
    expect(res[0].errorRate).toBe(0.12);
    expect(res[9].errorRate).toBe(0.03);
    // 后两名（0.02、0.01）被截断
    expect(res.some((r) => r.kpId === 'kp-q-00')).toBe(false);
    expect(res.some((r) => r.kpId === 'kp-q-01')).toBe(false);
  });

  it('空输入 → []', () => {
    expect(aggregateErrorByKp([], () => ['kp-a'])).toEqual([]);
  });
});

describe('03 §9 stats.recentRepeatSearches：近 7 天窗口、次数≥2、最近 query、排序、前 10', () => {
  function log(query: string, normalized: string, dayKey: string): SearchLog {
    return { query, normalized, dayKey };
  }

  it('同一 normalized 出现 ≥2 次才算重复；只出现 1 次的不返回', () => {
    const res = recentRepeatSearches([
      log('存货 跌价', '存货跌价', '2026-12-26'),
      log('存货跌价', '存货跌价', '2026-12-28'),
      log('收入确认', '收入确认', '2026-12-28'),
    ]);
    expect(res).toEqual([{ query: '存货跌价', count: 2 }]);
  });

  it('query 取窗口内最近一次出现的原始 query（同一 dayKey 取数组后者）', () => {
    const res = recentRepeatSearches([
      log('存货 跌价准备', '存货跌价', '2026-12-26'),
      log('存货跌价准备', '存货跌价', '2026-12-28'),
      log('存货跌价', '存货跌价', '2026-12-28'),
      log('存货跌价后', '存货跌价', '2026-12-27'),
    ]);
    expect(res).toEqual([{ query: '存货跌价', count: 4 }]);
  });

  it('默认 7 天窗口：基准日 = 日志最大 dayKey，窗口 [基准−6, 基准]', () => {
    const logs = [
      log('a', 'a', '2026-12-21'), // 窗口外（比基准早 7 天）
      log('a', 'a', '2026-12-22'), // 窗口内第一天
      log('b', 'b', '2026-12-22'),
      log('b', 'b', '2026-12-23'),
      log('a', 'a', '2026-12-22'),
      log('c', 'c', '2026-12-28'), // 基准日；只出现 1 次，不进结果
    ];
    const res = recentRepeatSearches(logs);
    // a 在窗口内次数 = 2（12-22 的两条）；窗口外的 12-21 不计；b = 2（12-22、12-23）
    // 同次数 → 最近出现日 desc：b 最近 12-23，a 最近 12-22 → b 在前
    expect(res).toEqual([
      { query: 'b', count: 2 },
      { query: 'a', count: 2 },
    ]);
  });

  it('days 参数：days=2 只统计 [基准−1, 基准]', () => {
    const res = recentRepeatSearches(
      [
        log('x', 'x', '2026-12-26'),
        log('x', 'x', '2026-12-27'),
        log('x', 'x', '2026-12-28'),
      ],
      2,
    );
    expect(res).toEqual([{ query: 'x', count: 2 }]);
  });

  it('days<=0 → []；空输入 → []', () => {
    expect(recentRepeatSearches([log('a', 'a', '2026-12-28')], 0)).toEqual([]);
    expect(recentRepeatSearches([log('a', 'a', '2026-12-28')], -3)).toEqual([]);
    expect(recentRepeatSearches([])).toEqual([]);
  });

  it('排序：count desc → 最近出现日 desc → query asc', () => {
    const res = recentRepeatSearches([
      // 次数 2 的三组
      log('q-b', 'q-b', '2026-12-28'),
      log('q-b', 'q-b', '2026-12-28'),
      log('q-a', 'q-a', '2026-12-28'),
      log('q-a', 'q-a', '2026-12-28'),
      log('q-old', 'q-old', '2026-12-25'),
      log('q-old', 'q-old', '2026-12-25'),
      // 次数 3 的一组
      log('q-top', 'q-top', '2026-12-22'),
      log('q-top', 'q-top', '2026-12-22'),
      log('q-top', 'q-top', '2026-12-22'),
    ]);
    expect(res.map((r) => r.query)).toEqual(['q-top', 'q-a', 'q-b', 'q-old']);
  });

  it('结果最多 10 条', () => {
    const logs: SearchLog[] = [];
    for (let i = 0; i < 12; i += 1) {
      const key = `k${String(i).padStart(2, '0')}`;
      logs.push(log(key, key, '2026-12-28'), log(key, key, '2026-12-28'));
    }
    const res = recentRepeatSearches(logs);
    expect(res).toHaveLength(10);
    expect(res.map((r) => r.query)).toEqual(
      ['k00', 'k01', 'k02', 'k03', 'k04', 'k05', 'k06', 'k07', 'k08', 'k09'],
    );
  });
});

describe('03 §9 stats.examHoldRate7d：近 7 天 rating≥3 占比（P2 护栏）', () => {
  function rl(rating: 1 | 2 | 3 | 4, reviewedAt: string): ReviewLog {
    return { questionId: 'q1', rating, reviewedAt };
  }

  it('空日志 → 0', () => {
    expect(examHoldRate7d([])).toBe(0);
  });

  it('基准 = 最新 reviewedAt；窗口 [基准−7d, 基准] 内 rating≥3 的占比', () => {
    const res = examHoldRate7d([
      rl(3, '2026-12-28T00:00:00.000Z'), // 基准，hold
      rl(4, '2026-12-27T00:00:00.000Z'), // hold
      rl(2, '2026-12-26T00:00:00.000Z'), // 不 hold
      rl(1, '2026-12-25T00:00:00.000Z'), // 不 hold
    ]);
    expect(res).toBe(0.5);
  });

  it('窗口边界：恰在基准−7d 的记录计入；早 1ms 的记录剔除', () => {
    const base = Date.parse('2026-12-28T00:00:00.000Z');
    const lower = new Date(base - 7 * 86_400_000).toISOString();
    const justBefore = new Date(base - 7 * 86_400_000 - 1).toISOString();
    const res = examHoldRate7d([
      rl(3, '2026-12-28T00:00:00.000Z'), // hold
      rl(2, lower), // 窗口内（含边界），不 hold
      rl(4, justBefore), // 窗口外，剔除
    ]);
    expect(res).toBe(0.5);
  });

  it('全部 rating≥3 → 1；全部 rating<3 → 0；单条 rating=3 → 1', () => {
    expect(
      examHoldRate7d([
        rl(3, '2026-12-28T00:00:00.000Z'),
        rl(4, '2026-12-27T00:00:00.000Z'),
      ]),
    ).toBe(1);
    expect(
      examHoldRate7d([
        rl(1, '2026-12-28T00:00:00.000Z'),
        rl(2, '2026-12-27T00:00:00.000Z'),
      ]),
    ).toBe(0);
    expect(examHoldRate7d([rl(3, '2026-12-28T00:00:00.000Z')])).toBe(1);
  });

  it('窗口外的旧记录既不进分子也不进分母', () => {
    const res = examHoldRate7d([
      rl(1, '2026-12-01T00:00:00.000Z'), // 很久以前，不 hold，应剔除
      rl(1, '2026-12-02T00:00:00.000Z'), // 同上
      rl(3, '2026-12-28T00:00:00.000Z'),
      rl(4, '2026-12-27T00:00:00.000Z'),
    ]);
    expect(res).toBe(1);
  });

  it('EPSILON 常量 = 1e-9', () => {
    expect(EPSILON).toBe(1e-9);
  });
});
