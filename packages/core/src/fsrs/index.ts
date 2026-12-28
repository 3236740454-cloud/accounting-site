/**
 * FSRS 适配层（03 §2）：DTO ↔ ts-fsrs 对象映射、日粒度归一（D1–D5）、状态字段回填。
 * 公式与默认参数以 ts-fsrs 6.0.1 官方实现为唯一事实来源，不手抄权重。
 */
import type { CardStateDTO, Rating } from '@accounting/contracts';
import { createEmptyCard, fsrs, type Card, type FSRS } from 'ts-fsrs';
import { DAY_MS, addDays, dayStartUtc, toDayKey } from '../day';

/** 03 §2.1：CardState 与契约 CardStateDTO 为同一九字段结构。 */
export type CardState = CardStateDTO;

export interface FSRSConfig {
  requestRetention: number;
  maximumIntervalDays: number;
  enableFuzz: false;
}

export const DEFAULT_FSRS_CONFIG: FSRSConfig = Object.freeze({
  requestRetention: 0.9,
  maximumIntervalDays: 36500,
  enableFuzz: false,
});

export interface SchedulePreviewItem {
  rating: Rating;
  nextDueAt: string;
  intervalDays: number;
}

/**
 * 调度器默认学习步骤数（'1m','10m' → 2；'10m' → 1）。
 * 来自 ts-fsrs 公开默认参数，而不是手抄魔数。
 */
const DEFAULT_SCHEDULER: FSRS = fsrs();
const LEARNING_STEPS_LENGTH: number = DEFAULT_SCHEDULER.parameters.learning_steps.length;
const RELEARNING_STEPS_LENGTH: number = DEFAULT_SCHEDULER.parameters.relearning_steps.length;

const schedulerCache = new Map<string, FSRS>();

function schedulerFor(cfg: FSRSConfig): FSRS {
  const key = `${cfg.requestRetention}|${cfg.maximumIntervalDays}|${cfg.enableFuzz}`;
  const cached = schedulerCache.get(key);
  if (cached) return cached;
  const created = fsrs({
    request_retention: cfg.requestRetention,
    maximum_interval: cfg.maximumIntervalDays,
    enable_fuzz: cfg.enableFuzz,
    enable_short_term: true,
  });
  schedulerCache.set(key, created);
  return created;
}

/**
 * DTO 九字段没有 ts-fsrs 的 learning_steps（学习步骤游标），这里按 03 §2 的日粒度语义推断：
 * - Review(2) → 0；
 * - Learning(1)/Relearning(3) 且上次评分 >= 3（Good/Easy，即推进了步骤）→ 停在步骤列表末端；
 * - 其余（上次评 1/2）→ 停在步骤 0。
 * 这样渐进重放 [新卡→3→3→1→3→4] 与 [新卡→1→2] 与 ts-fsrs 直接持卡调用逐位一致。
 */
function inferLearningSteps(state: CardState): number {
  if (state.state === 2) return 0;
  const advanced = state.state === 1 || state.state === 3;
  if (advanced && state.lastRating !== null && state.lastRating >= 3) {
    return state.state === 1 ? LEARNING_STEPS_LENGTH - 1 : RELEARNING_STEPS_LENGTH - 1;
  }
  return 0;
}

function toLegacyCard(state: CardState | null, now: Date): Card {
  if (state === null || state.state === 0) return createEmptyCard(now);
  return {
    due: state.nextDueAt ? new Date(state.nextDueAt) : now,
    stability: state.stability,
    difficulty: state.difficulty,
    scheduled_days: state.scheduledDays,
    learning_steps: inferLearningSteps(state),
    reps: state.reps,
    lapses: state.lapses,
    state: state.state,
    last_review: state.lastReviewAt ? new Date(state.lastReviewAt) : now,
  };
}

/** D2–D4：nextDueAt = max(dayStartUtc(toDayKey(fsrsDue)), 次日北京 00:00)。 */
function normalizeDue(fsrsDue: Date, now: Date): Date {
  const dayFloor = dayStartUtc(toDayKey(fsrsDue));
  const minDue = dayStartUtc(addDays(toDayKey(now), 1));
  return new Date(Math.max(dayFloor.getTime(), minDue.getTime()));
}

/** 按 ts-fsrs 调度一次；结果落到服务端 Asia/Shanghai 日粒度（D1–D5）。 */
export function schedule(
  state: CardState | null,
  rating: Rating,
  now: Date,
  cfg: FSRSConfig,
): CardState {
  const scheduler = schedulerFor(cfg);
  const card = toLegacyCard(state, now);
  const { card: next } = scheduler.next(card, now, rating);

  const nextDueAt = normalizeDue(next.due, now);
  const scheduledDays = Math.max(1, Math.round((nextDueAt.getTime() - now.getTime()) / DAY_MS));
  const elapsedDays =
    state !== null && state.lastReviewAt !== null
      ? Math.max(0, Math.floor((now.getTime() - Date.parse(state.lastReviewAt)) / DAY_MS))
      : 0;

  return {
    state: next.state,
    stability: next.stability,
    difficulty: next.difficulty,
    reps: next.reps,
    lapses: next.lapses,
    nextDueAt: nextDueAt.toISOString(),
    lastReviewAt: now.toISOString(),
    elapsedDays,
    scheduledDays,
    lastRating: rating,
  };
}

export function preview(
  state: CardState | null,
  now: Date,
  cfg: FSRSConfig,
): SchedulePreviewItem[] {
  const ratings: Rating[] = [1, 2, 3, 4];
  return ratings.map((rating) => {
    const next = schedule(state, rating, now, cfg);
    return {
      rating,
      nextDueAt: next.nextDueAt as string,
      intervalDays: next.scheduledDays,
    };
  });
}

/** 03 §2.1：当前可提取率预测（供 UI 与统计使用）。 */
export function retrievability(state: CardState | null, now: Date): number {
  if (state === null || state.state === 0 || state.lastReviewAt === null) return 0;
  const scheduler = schedulerFor(DEFAULT_FSRS_CONFIG);
  const card = toLegacyCard(state, now);
  const value = scheduler.retrievability(card, now);
  if (!Number.isFinite(value)) return 0;
  return value;
}
