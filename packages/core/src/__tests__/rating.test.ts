import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPECTED_SECONDS,
  MAX_RATING_ELAPSED_MS,
  MIN_RATING_ELAPSED_MS,
  ratingFromAnswer,
} from '../rating';

describe('03 §9 rating：四档边界（0.6、1.5）', () => {
  it('r = 0.6 整 → 4（Easy）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_000, expectedSeconds: 30 })).toBe(4);
  });

  it('r 略大于 0.6（18001ms / 30s）→ 3（Good）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_001, expectedSeconds: 30 })).toBe(3);
  });

  it('r = 1.5 整 → 3（Good）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 45_000, expectedSeconds: 30 })).toBe(3);
  });

  it('r 略大于 1.5（45001ms / 30s）→ 2（Hard）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 45_001, expectedSeconds: 30 })).toBe(2);
  });

  it('r 远小于 0.6（3000ms / 30s → 0.1）→ 4（Easy）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 3_000, expectedSeconds: 30 })).toBe(4);
  });

  it('答对但很慢（600000ms / 30s → 20）→ 2（Hard）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 600_000, expectedSeconds: 30 })).toBe(2);
  });
});

describe('03 §9 rating：elapsedMs clamp [300, 600000]', () => {
  it('clamp 常量：MIN=300、MAX=600000', () => {
    expect(MIN_RATING_ELAPSED_MS).toBe(300);
    expect(MAX_RATING_ELAPSED_MS).toBe(600_000);
  });

  it('下界：elapsedMs 小于 300（含 0/负数）按 300 计，r 恒 ≤ 0.6 → 4', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 0, expectedSeconds: 30 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 100, expectedSeconds: 30 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: -5_000, expectedSeconds: 30 })).toBe(4);
    // 下界 clamp 的可观察效果：expectedSeconds=0.5s 时 300ms 恰为 r=0.6（未 clamp 的负值/零不会改变档位，这里只验证边界不抛错）
    expect(ratingFromAnswer({ correct: true, elapsedMs: 299, expectedSeconds: 0.5 })).toBe(4);
  });

  it('上界：elapsedMs 超过 600000 按 600000 计（1000000ms / expected 1100s：0.5454 → 4；未 clamp 会是 0.909 → 3）', () => {
    expect(
      ratingFromAnswer({ correct: true, elapsedMs: 1_000_000, expectedSeconds: 1_100 }),
    ).toBe(4);
    expect(
      ratingFromAnswer({ correct: true, elapsedMs: 999_999_999, expectedSeconds: 1_100 }),
    ).toBe(4);
  });

  it('clamp 边界值本身：300ms → 4；600000ms → 2（默认 30s）', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 300, expectedSeconds: 30 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 600_000, expectedSeconds: 30 })).toBe(2);
  });
});

describe('03 §9 rating：缺省 expectedSeconds（30s）', () => {
  it('DEFAULT_EXPECTED_SECONDS = 30', () => {
    expect(DEFAULT_EXPECTED_SECONDS).toBe(30);
  });

  it('缺省时按 30s：18000 → 4；18001 → 3；45000 → 3；45001 → 2', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_000 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_001 })).toBe(3);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 45_000 })).toBe(3);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 45_001 })).toBe(2);
  });

  it('expectedSeconds 显式传入时覆盖缺省值：60s 下 36000ms → r=0.6 → 4；36001 → 3', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 36_000, expectedSeconds: 60 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 36_001, expectedSeconds: 60 })).toBe(3);
  });

  it('expectedSeconds = 0 / undefined 视为缺省 30s', () => {
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_000, expectedSeconds: 0 })).toBe(4);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_001, expectedSeconds: 0 })).toBe(3);
    expect(ratingFromAnswer({ correct: true, elapsedMs: 18_000, expectedSeconds: undefined })).toBe(4);
  });
});

describe('03 §9 rating：!correct → 1（Again）', () => {
  it('答错恒为 1，忽略 elapsedMs / expectedSeconds', () => {
    expect(ratingFromAnswer({ correct: false, elapsedMs: 300 })).toBe(1);
    expect(ratingFromAnswer({ correct: false, elapsedMs: 10_000, expectedSeconds: 30 })).toBe(1);
    expect(ratingFromAnswer({ correct: false, elapsedMs: 9_999_999, expectedSeconds: 600 })).toBe(1);
  });
});
