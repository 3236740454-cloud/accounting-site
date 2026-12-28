/**
 * 答题结果 → FSRS 评分（03 §2 / §9）。
 * 1 Again / 2 Hard / 3 Good / 4 Easy。
 */
import type { Rating } from '@accounting/contracts';

export const DEFAULT_EXPECTED_SECONDS = 30;
export const MIN_RATING_ELAPSED_MS = 300;
export const MAX_RATING_ELAPSED_MS = 600_000;

const EPSILON = 1e-9;

export interface RatingInput {
  correct: boolean;
  elapsedMs: number;
  expectedSeconds?: number;
}

/**
 * 按 03 §2 计算评分：
 * - 答错 → 1（Again）；
 * - elapsedMs 先 clamp 到 [300, 600000]；
 * - r = elapsedMs / ((expectedSeconds || 30) * 1000)；
 * - r <= 0.6 → 4；r <= 1.5 → 3；否则 → 2。
 */
export function ratingFromAnswer(input: RatingInput): Rating {
  if (!input.correct) return 1;
  const clamped = Math.min(MAX_RATING_ELAPSED_MS, Math.max(MIN_RATING_ELAPSED_MS, input.elapsedMs));
  const expectedSeconds = input.expectedSeconds || DEFAULT_EXPECTED_SECONDS;
  const r = clamped / (expectedSeconds * 1000);
  if (r <= 0.6 + EPSILON) return 4;
  if (r <= 1.5 + EPSILON) return 3;
  return 2;
}
