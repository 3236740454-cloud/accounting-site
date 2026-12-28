import { describe, expect, it } from 'vitest';
import {
  CONFIDENCE_THRESHOLD,
  CONFIDENCE_VERIFIED_THRESHOLD,
  computeConfidence,
  type ConfidenceInput,
  type SourceTier,
} from '../confidence';
import { addDays } from '../day';

const NOW = new Date('2026-12-28T00:00:00.000Z');

function input(over: Partial<ConfidenceInput> = {}): ConfidenceInput {
  return {
    sourceTier: 'official',
    examRefs: [],
    sourceDate: '2026-12-28',
    distinctSources: 1,
    ...over,
  };
}

describe('03 §7 confidence：四维权重与总分（0.35/0.25/0.20/0.20，round 3 位）', () => {
  it('阈值常量：0.65（进入自动队列）与 0.8（verified）', () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.65);
    expect(CONFIDENCE_VERIFIED_THRESHOLD).toBe(0.8);
  });

  it('四维满分：official + 2 条 examRefs + 新日期 + 3 个不同来源 → score=1、verified', () => {
    const res = computeConfidence(
      input({ sourceTier: 'official', examRefs: ['a', 'b'], sourceDate: '2026-12-28', distinctSources: 3 }),
      NOW,
    );
    expect(res).toEqual({
      score: 1,
      dims: { sourceLevel: 1, examCorroboration: 1, timeliness: 1, crossSource: 1 },
      level: 'verified',
    });
  });

  it('sourceLevel 映射：official 1.0 / textbook 0.85 / cpa-material 0.8 / third-party 0.65 / other 0.3', () => {
    const tiers: Array<[SourceTier, number]> = [
      ['official', 1],
      ['textbook', 0.85],
      ['cpa-material', 0.8],
      ['third-party', 0.65],
      ['other', 0.3],
    ];
    for (const [tier, expected] of tiers) {
      const res = computeConfidence(input({ sourceTier: tier }), NOW);
      expect(res.dims.sourceLevel).toBe(expected);
    }
  });

  it('examCorroboration = min(1, examRefs.length / 2)：0→0、1→0.5、2→1、5→1', () => {
    expect(computeConfidence(input({ examRefs: [] }), NOW).dims.examCorroboration).toBe(0);
    expect(computeConfidence(input({ examRefs: ['a'] }), NOW).dims.examCorroboration).toBe(0.5);
    expect(computeConfidence(input({ examRefs: ['a', 'b'] }), NOW).dims.examCorroboration).toBe(1);
    expect(
      computeConfidence(input({ examRefs: ['a', 'b', 'c', 'd', 'e'] }), NOW).dims.examCorroboration,
    ).toBe(1);
  });

  it('crossSource = min(1, 0.4 + 0.3×(distinctSources−1))：1→0.4、2→0.7、3→1、5→1', () => {
    expect(computeConfidence(input({ distinctSources: 1 }), NOW).dims.crossSource).toBe(0.4);
    expect(computeConfidence(input({ distinctSources: 2 }), NOW).dims.crossSource).toBe(0.7);
    expect(computeConfidence(input({ distinctSources: 3 }), NOW).dims.crossSource).toBe(1);
    expect(computeConfidence(input({ distinctSources: 5 }), NOW).dims.crossSource).toBe(1);
  });

  it('加权求和逐项验证：官方 + 0 refs + 新日期 + 1 来源 = 0.35 + 0 + 0.20 + 0.08 = 0.63', () => {
    const res = computeConfidence(input({ examRefs: [], distinctSources: 1 }), NOW);
    expect(res.score).toBe(0.63);
    expect(res.dims).toEqual({
      sourceLevel: 1,
      examCorroboration: 0,
      timeliness: 1,
      crossSource: 0.4,
    });
    expect(res.level).toBe('draft');
  });

  it('score 四舍五入到 3 位小数：textbook + 1 ref（时间衰减 0.4）→ 0.583，third-party 同参数 → 0.513；0.655 等 3 位值原样', () => {
    const a = computeConfidence(
      input({ sourceTier: 'textbook', examRefs: ['a'], sourceDate: '2024-12-27', distinctSources: 1 }),
      NOW,
    );
    expect(a.score).toBe(0.583);
    expect(a.level).toBe('draft'); // 0.583 < 0.65

    const low = computeConfidence(
      input({ sourceTier: 'third-party', examRefs: ['a'], sourceDate: '2024-12-27', distinctSources: 1 }),
      NOW,
    );
    expect(low.score).toBe(0.513);
    expect(low.level).toBe('draft');

    const b = computeConfidence(
      input({ sourceTier: 'cpa-material', examRefs: ['a'], sourceDate: '2026-06-30', distinctSources: 1 }),
      NOW,
    );
    expect(b.score).toBe(0.655);
    expect(b.level).toBe('review');

    const c = computeConfidence(
      input({ sourceTier: 'other', examRefs: ['a', 'b'], sourceDate: '2026-12-28', distinctSources: 3 }),
      NOW,
    );
    expect(c.score).toBe(0.755);
    expect(c.level).toBe('review');
  });

  it('多个组合的 score / level 对拍', () => {
    const cases: Array<{ in: Partial<ConfidenceInput>; score: number; level: 'verified' | 'review' | 'draft' }> = [
      {
        in: { sourceTier: 'textbook', examRefs: ['a', 'b'], sourceDate: '2026-06-30', distinctSources: 1 },
        score: 0.798,
        level: 'review',
      },
      {
        in: { sourceTier: 'cpa-material', examRefs: ['a', 'b'], sourceDate: '2025-12-28', distinctSources: 2 },
        score: 0.84,
        level: 'verified',
      },
      {
        in: { sourceTier: 'third-party', examRefs: ['a'], sourceDate: '2025-12-28', distinctSources: 2 },
        score: 0.663,
        level: 'review',
      },
      {
        in: { sourceTier: 'third-party', examRefs: ['a'], sourceDate: '2026-12-28', distinctSources: 1 },
        score: 0.633,
        level: 'draft',
      },
      {
        in: { sourceTier: 'textbook', examRefs: [], sourceDate: '2026-12-28', distinctSources: 2 },
        score: 0.638,
        level: 'draft',
      },
      {
        in: { sourceTier: 'other', examRefs: [], sourceDate: '2026-12-28', distinctSources: 1 },
        score: 0.385,
        level: 'draft',
      },
      {
        in: { sourceTier: 'third-party', examRefs: ['a', 'b'], sourceDate: '2025-12-28', distinctSources: 2 },
        score: 0.788,
        level: 'review',
      },
      {
        in: { sourceTier: 'official', examRefs: ['a'], sourceDate: '2024-01-01', distinctSources: 1 },
        score: 0.635,
        level: 'draft',
      },
    ];
    for (const c of cases) {
      const res = computeConfidence(input(c.in), NOW);
      expect(res.score).toBe(c.score);
      expect(res.level).toBe(c.level);
    }
  });
});

describe('03 §7 confidence：timeliness 时效档位边界（180/365/730 天）', () => {
  function timelinessAt(ageDays: number): number {
    const sourceDate = addDays('2026-12-28', -ageDays);
    return computeConfidence(input({ sourceDate, examRefs: ['a', 'b'], distinctSources: 3 }), NOW).dims
      .timeliness;
  }

  it('0 天（今天）→ 1.0', () => {
    expect(timelinessAt(0)).toBe(1);
  });

  it('180 天（含）→ 1.0；181 天 → 0.85', () => {
    expect(timelinessAt(180)).toBe(1);
    expect(timelinessAt(181)).toBe(0.85);
  });

  it('365 天（含）→ 0.85；366 天 → 0.65', () => {
    expect(timelinessAt(365)).toBe(0.85);
    expect(timelinessAt(366)).toBe(0.65);
  });

  it('730 天（含）→ 0.65；731 天 → 0.4', () => {
    expect(timelinessAt(730)).toBe(0.65);
    expect(timelinessAt(731)).toBe(0.4);
  });

  it('未来日期（负 ageDays）按最新 → 1.0', () => {
    expect(timelinessAt(-10)).toBe(1);
  });

  it('完整 ISO 时间串作为 sourceDate 也可解析（按日期串 T00:00:00Z 口径）', () => {
    const res = computeConfidence(
      input({ sourceDate: '2026-12-28T00:00:00.000Z', examRefs: ['a', 'b'], distinctSources: 3 }),
      NOW,
    );
    expect(res.dims.timeliness).toBe(1);
    expect(res.score).toBe(1);
  });
});

describe('03 §7 confidence：level 阈值边界（≥0.65 review、≥0.8 verified，带 1e-9 容差）', () => {
  it('score 恰为 0.65 → review（不是 draft）', () => {
    // cpa-material(0.8) + 0 refs + 181 天(0.85) + 3 来源(1)：0.28+0+0.17+0.20 = 0.65
    const res = computeConfidence(
      input({ sourceTier: 'cpa-material', examRefs: [], sourceDate: '2026-06-30', distinctSources: 3 }),
      NOW,
    );
    expect(res.score).toBe(0.65);
    expect(res.level).toBe('review');
  });

  it('score 恰为 0.8 → verified（不是 review）', () => {
    // cpa-material(0.8) + 2 refs(1) + 366 天(0.65) + 2 来源(0.7)：0.28+0.25+0.13+0.14 = 0.80
    const res = computeConfidence(
      input({ sourceTier: 'cpa-material', examRefs: ['a', 'b'], sourceDate: '2025-12-27', distinctSources: 2 }),
      NOW,
    );
    expect(res.score).toBe(0.8);
    expect(res.level).toBe('verified');
  });

  it('0.65 下方最近组合 → draft；0.8 下方 0.798 → review', () => {
    const belowReview = computeConfidence(
      input({ sourceTier: 'third-party', examRefs: ['a'], sourceDate: '2026-12-28', distinctSources: 1 }),
      NOW,
    );
    expect(belowReview.score).toBe(0.633);
    expect(belowReview.score).toBeLessThan(0.65);
    expect(belowReview.level).toBe('draft');

    const belowVerified = computeConfidence(
      input({ sourceTier: 'textbook', examRefs: ['a', 'b'], sourceDate: '2026-06-30', distinctSources: 1 }),
      NOW,
    );
    expect(belowVerified.score).toBe(0.798);
    expect(belowVerified.level).toBe('review');
  });

  it('level 取值仅在 verified / review / draft 三者内', () => {
    const tiers: SourceTier[] = ['official', 'textbook', 'cpa-material', 'third-party', 'other'];
    for (const tier of tiers) {
      for (const refs of [[], ['a'], ['a', 'b']]) {
        for (const sources of [1, 2, 3]) {
          const res = computeConfidence(
            input({ sourceTier: tier, examRefs: refs, distinctSources: sources }),
            NOW,
          );
          expect(['verified', 'review', 'draft']).toContain(res.level);
          if (res.score >= 0.8) expect(res.level).toBe('verified');
          else if (res.score >= 0.65) expect(res.level).toBe('review');
          else expect(res.level).toBe('draft');
        }
      }
    }
  });
});

describe('03 §7 confidence：确定性与无隐式时钟', () => {
  it('同一入参两次计算深相等（NOW 固定）', () => {
    const i = input({ sourceTier: 'third-party', examRefs: ['a'], sourceDate: '2025-12-28', distinctSources: 2 });
    expect(computeConfidence(i, NOW)).toEqual(computeConfidence(i, NOW));
  });

  it('传入不同的 now 只影响 timeliness：同一日期在早一年时时效更高', () => {
    const i = input({ sourceTier: 'official', examRefs: ['a', 'b'], sourceDate: '2024-12-28', distinctSources: 3 });
    const t2026 = computeConfidence(i, new Date('2026-12-28T00:00:00.000Z')).dims.timeliness;
    const t2024 = computeConfidence(i, new Date('2024-12-28T00:00:00.000Z')).dims.timeliness;
    expect(t2026).toBe(0.65);
    expect(t2024).toBe(1);
  });

  it('不修改入参对象', () => {
    const i = input({ examRefs: ['a'] });
    const snapshot = JSON.parse(JSON.stringify(i)) as ConfidenceInput;
    computeConfidence(i, NOW);
    expect(i).toEqual(snapshot);
  });
});
