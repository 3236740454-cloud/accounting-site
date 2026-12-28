/**
 * 置信度四维评分（03 §7 / 04 §3）：确定性、无 I/O、无隐式时钟（now 由入参传入）。
 * score = 0.35·sourceLevel + 0.25·examCorroboration + 0.20·timeliness + 0.20·crossSource
 */
import type { ConfidenceLevel } from '@accounting/contracts';
import { DAY_MS } from './day';

/** 04 §3：score >= 0.65 才可进入每日自动队列（I-11）。 */
export const CONFIDENCE_THRESHOLD = 0.65;
/** 04 §3：score >= 0.8 记为 verified。 */
export const CONFIDENCE_VERIFIED_THRESHOLD = 0.8;

const EPSILON = 1e-9;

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

const SOURCE_LEVEL: Record<SourceTier, number> = {
  official: 1.0,
  textbook: 0.85,
  'cpa-material': 0.8,
  'third-party': 0.65,
  other: 0.3,
};

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** sourceDate（YYYY-MM-DD）按 UTC 零点解析；兼容完整 ISO 时间串。 */
function sourceEpochMs(sourceDate: string): number {
  if (DATE_ONLY_RE.test(sourceDate)) return Date.parse(`${sourceDate}T00:00:00.000Z`);
  return Date.parse(sourceDate);
}

/**
 * 04 §3：score = 0.35·sourceLevel + 0.25·examCorroboration + 0.20·timeliness + 0.20·crossSource。
 * 结果 score 四舍五入到 3 位小数。
 * level：score >= 0.8 → verified；>= 0.65 → review；否则 draft（比较带 1e-9 容差）。
 */
export function computeConfidence(input: ConfidenceInput, now: Date): ConfidenceResult {
  const sourceLevel = SOURCE_LEVEL[input.sourceTier];

  const examCorroboration = Math.min(1, input.examRefs.length / 2);

  const sourceMs = sourceEpochMs(input.sourceDate);
  const ageDays = Number.isFinite(sourceMs) ? (now.getTime() - sourceMs) / DAY_MS : Number.POSITIVE_INFINITY;
  let timeliness: number;
  if (ageDays <= 180 + EPSILON) timeliness = 1.0;
  else if (ageDays <= 365 + EPSILON) timeliness = 0.85;
  else if (ageDays <= 730 + EPSILON) timeliness = 0.65;
  else timeliness = 0.4;

  const crossSource = Math.min(1, 0.4 + 0.3 * (input.distinctSources - 1));

  const rawScore =
    0.35 * sourceLevel +
    0.25 * examCorroboration +
    0.2 * timeliness +
    0.2 * crossSource;
  const score = Math.round(rawScore * 1000) / 1000;

  let level: ConfidenceLevel;
  if (score + EPSILON >= CONFIDENCE_VERIFIED_THRESHOLD) level = 'verified';
  else if (score + EPSILON >= CONFIDENCE_THRESHOLD) level = 'review';
  else level = 'draft';

  return {
    score,
    dims: { sourceLevel, examCorroboration, timeliness, crossSource },
    level,
  };
}
