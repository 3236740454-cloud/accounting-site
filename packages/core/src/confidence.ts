import type { ConfidenceLevel } from '@accounting/contracts';
import { NotImplementedError } from './errors';

/** 04 §3：score >= 0.65 才可进入每日自动队列（I-11）。 */
export const CONFIDENCE_THRESHOLD = 0.65;
/** 04 §3：score >= 0.8 记为 verified。 */
export const CONFIDENCE_VERIFIED_THRESHOLD = 0.8;

export type SourceTier = 'official' | 'textbook' | 'cpa-material' | 'third-party' | 'other';

export interface ConfidenceInput {
  sourceTier: SourceTier;
  examRefs: string[];
  sourceDate: string;
  distinctSources: number;
}

export interface ConfidenceDims {
  sourceLevel: number;
  examCorroboration: number;
  timeliness: number;
  crossSource: number;
}

export interface ConfidenceResult {
  score: number;
  dims: ConfidenceDims;
  level: ConfidenceLevel;
}

/**
 * 04 §3：score = 0.35·sourceLevel + 0.25·examCorroboration + 0.20·timeliness + 0.20·crossSource。
 * 结果 score 四舍五入到 3 位小数。
 */
export function computeConfidence(_input: ConfidenceInput, _now: Date): ConfidenceResult {
  throw new NotImplementedError('computeConfidence');
}
