/**
 * KP 级记忆聚合 / 遗忘曲线 / 手动遗忘调整（docs/08 §3，T13）。
 * 复用 ts-fsrs 6.0.1 的 FSRS-6 遗忘曲线公式；确定性纯函数，now 全程注入。
 */
import type { CardStateDTO } from '@accounting/contracts';
import { fsrs } from 'ts-fsrs';
import { DAY_MS, addDays, dayStartUtc, toDayKey } from './day';

/** 手动遗忘标记后 stability 的衰减系数（docs/08 §3）。 */
export const FORGET_MARK_FACTOR = { forgot: 0.35, fuzzy: 0.6 } as const;

/** 手动遗忘标记后 stability 的下限（docs/08 §3）。 */
export const KP_MIN_STABILITY = 0.2;

/** 默认使用的 FSRS-6 模型（ts-fsrs 默认参数，仅读取 forgettingCurve）。 */
const DEFAULT_MODEL = fsrs().model;

/**
 * KP 当前 stability = 关联题目中 state>0 的题的平均 stability；无已学题 → 0。
 */
export function kpStabilityFromQuestions(states: CardStateDTO[]): number {
  let sum = 0;
  let count = 0;
  for (const s of states) {
    if (s.state > 0) {
      sum += s.stability;
      count += 1;
    }
  }
  return count === 0 ? 0 : sum / count;
}

/**
 * 单个记忆状态在 now 时的可提取率 R(t)。
 * 与 ts-fsrs `retrievability` 同源：elapsedDays = max(0, floor((now - lastReviewAt) / 24h))，
 * 再由 FSRS-6 遗忘曲线给出 R；stability<=0 或 lastReviewAt 为空 → 0。
 */
export function kpRetrievability(stability: number, lastReviewAt: string | null, now: Date): number {
  if (!Number.isFinite(stability) || !(stability > 0)) return 0;
  if (lastReviewAt === null) return 0;
  const last = Date.parse(lastReviewAt);
  if (!Number.isFinite(last)) return 0;
  const elapsedDays = Math.max(0, Math.floor((now.getTime() - last) / DAY_MS));
  const value = DEFAULT_MODEL.forgettingCurve({ difficulty: 0, stability }, elapsedDays);
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * 未来 `days` 天的遗忘曲线：day=0..days（含两端），默认 30 → 31 个点。
 * 第 day 个点 = kpRetrievability(stability, lastReviewAt, now + day*24h)，单调不增。
 */
export function forgettingCurveSeries(
  stability: number,
  lastReviewAt: string | null,
  now: Date,
  days: number = 30,
): { day: number; retention: number }[] {
  const total = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 30;
  const series: { day: number; retention: number }[] = [];
  for (let day = 0; day <= total; day += 1) {
    series.push({
      day,
      retention: kpRetrievability(stability, lastReviewAt, new Date(now.getTime() + day * DAY_MS)),
    });
  }
  return series;
}

/**
 * 手动遗忘标记（docs/08 §3）：
 * - stability = max(KP_MIN_STABILITY, stability × factor)；
 * - forgot → nextDueAt = now.toISOString()；
 * - fuzzy  → nextDueAt = dayStartUtc(addDays(toDayKey(now), 1)).toISOString()；
 * - lapses + 1；lastRating 不变；不修改入参。
 */
export function applyForgetMark(
  state: CardStateDTO,
  kind: 'forgot' | 'fuzzy',
  now: Date,
): CardStateDTO {
  const factor = FORGET_MARK_FACTOR[kind];
  const stability = Math.max(KP_MIN_STABILITY, state.stability * factor);
  const nextDueAt =
    kind === 'forgot'
      ? now.toISOString()
      : dayStartUtc(addDays(toDayKey(now), 1)).toISOString();
  return {
    ...state,
    stability,
    nextDueAt,
    lapses: state.lapses + 1,
  };
}

/** 撤销手动遗忘标记：原样恢复 before（返回新对象，不改入参）。 */
export function revertForgetMark(state: CardStateDTO, before: CardStateDTO): CardStateDTO {
  void state;
  return { ...before };
}
