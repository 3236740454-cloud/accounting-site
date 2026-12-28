import type { Rating } from '@accounting/contracts';
import { NotImplementedError } from './errors';

export const DEFAULT_EXPECTED_SECONDS = 30;
export const MIN_RATING_ELAPSED_MS = 300;
export const MAX_RATING_ELAPSED_MS = 600_000;

export interface RatingInput {
  correct: boolean;
  elapsedMs: number;
  expectedSeconds?: number;
}

/**
 * 03 §3：把一次作答（对错 + 用时）转成 FSRS 评分。
 * 答错 → 1；答对按 r = elapsedMs / (expectedSeconds*1000)：r<=0.6 → 4，r<=1.5 → 3，否则 2。
 */
export function ratingFromAnswer(_input: RatingInput): Rating {
  throw new NotImplementedError('ratingFromAnswer');
}
