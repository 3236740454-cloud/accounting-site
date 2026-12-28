/**
 * ratingFromAnswer 接入层（03 §3）：
 * 直接调用 @accounting/core 的 ratingFromAnswer；若 core 尚未落地（抛 NotImplementedError），
 * 使用同逻辑本地 fallback 兜底，保证 T07 在 core-algo 并行完成前可独立运行与测试。
 * core 实现落地后自动走真实现（fallback 不再被触发）。
 */
import type { Rating } from '@accounting/contracts';
import { ratingFromAnswer as coreRatingFromAnswer } from '@accounting/core';

export const DEFAULT_EXPECTED_SECONDS = 30;
export const MIN_RATING_ELAPSED_MS = 300;
export const MAX_RATING_ELAPSED_MS = 600_000;

export interface RatingInput {
  correct: boolean;
  elapsedMs: number;
  expectedSeconds?: number;
}

/** 与 03 §3 同逻辑的本地兜底：答错→1；r = elapsedMs/(expectedSeconds*1000)：r<=0.6→4，r<=1.5→3，否则 2；elapsedMs clamp 到 [300,600000]。 */
export function ratingFromAnswerFallback(input: RatingInput): Rating {
  const expectedSeconds =
    typeof input.expectedSeconds === 'number' && Number.isFinite(input.expectedSeconds) && input.expectedSeconds > 0
      ? input.expectedSeconds
      : DEFAULT_EXPECTED_SECONDS;
  const rawElapsed = Number.isFinite(input.elapsedMs) ? input.elapsedMs : 0;
  const elapsedMs = Math.min(MAX_RATING_ELAPSED_MS, Math.max(MIN_RATING_ELAPSED_MS, rawElapsed));
  if (!input.correct) return 1;
  const r = elapsedMs / (expectedSeconds * 1000);
  if (r <= 0.6) return 4;
  if (r <= 1.5) return 3;
  return 2;
}

function isNotImplemented(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === 'NotImplementedError' || /not implemented/i.test(err.message);
}

/** 优先 core 实现；core 未落地时回退本地同逻辑。 */
export function ratingFromAnswer(input: RatingInput): Rating {
  try {
    return coreRatingFromAnswer(input);
  } catch (err) {
    if (isNotImplemented(err)) return ratingFromAnswerFallback(input);
    throw err;
  }
}
