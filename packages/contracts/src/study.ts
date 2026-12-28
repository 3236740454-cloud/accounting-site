import { z } from 'zod';
import {
  DayKeySchema,
  IsoDateTimeSchema,
  OkResponseSchema,
  QueueOriginSchema,
  QueueStatusSchema,
  RatingSchema,
} from './common';

/** FSRS 状态快照（CardStateDTO）。采用 03 §2.1 的九字段超集。 */
export const CardStateDTOSchema = z.object({
  state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  stability: z.number(),
  difficulty: z.number(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  nextDueAt: IsoDateTimeSchema.nullable(),
  lastReviewAt: IsoDateTimeSchema.nullable(),
  elapsedDays: z.number().int().nonnegative(),
  scheduledDays: z.number().int().nonnegative(),
  lastRating: RatingSchema.nullable(),
});
export type CardStateDTO = z.infer<typeof CardStateDTOSchema>;

export const QueueItemDTOSchema = z.object({
  queueItemId: z.string().min(1),
  questionId: z.string().min(1),
  origin: QueueOriginSchema,
  dayKey: DayKeySchema,
  status: QueueStatusSchema,
  state: CardStateDTOSchema.nullable(),
});
export type QueueItemDTO = z.infer<typeof QueueItemDTOSchema>;

export const TodayDTOSchema = z.object({
  dayKey: DayKeySchema,
  cap: z.number().int().positive(),
  answeredToday: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  serverNow: IsoDateTimeSchema,
  items: z.array(QueueItemDTOSchema),
});
export type TodayDTO = z.infer<typeof TodayDTOSchema>;

/* ---------- 队列 ---------- */

export const QueueAddRequestSchema = z.object({
  questionId: z.string().min(1),
  origin: z.enum(['pin', 'search', 'mistake']),
});
export type QueueAddRequest = z.infer<typeof QueueAddRequestSchema>;

export const QueueAddResponseSchema = z.object({ item: QueueItemDTOSchema });
export type QueueAddResponse = z.infer<typeof QueueAddResponseSchema>;

export const QueueSkipRequestSchema = z.object({ queueItemId: z.string().min(1) });
export type QueueSkipRequest = z.infer<typeof QueueSkipRequestSchema>;

export const QueueServeRequestSchema = z.object({
  queueItemId: z.string().min(1),
  servedAt: IsoDateTimeSchema.optional(),
});
export type QueueServeRequest = z.infer<typeof QueueServeRequestSchema>;

/* ---------- 作答提交（FSRS 结算） ---------- */

export const ReviewRequestSchema = z.object({
  questionId: z.string().min(1),
  queueItemId: z.string().min(1).nullable().optional(),
  rating: RatingSchema,
  correct: z.boolean(),
  elapsedMs: z.number().int().nonnegative(),
  idempotencyKey: z.string().min(1),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const ReviewResponseSchema = z.object({
  ok: z.literal(true),
  replayed: z.boolean(),
  state: CardStateDTOSchema,
  nextDueAt: IsoDateTimeSchema,
  today: z.object({
    dayKey: DayKeySchema,
    answered: z.number().int().nonnegative(),
    cap: z.number().int().positive(),
  }),
});
export type ReviewResponse = z.infer<typeof ReviewResponseSchema>;

/* ---------- 学习会话 / 时长心跳 ---------- */

export const StudySessionStartResponseSchema = z.object({
  sessionId: z.string().min(1),
  startedAt: IsoDateTimeSchema,
  dayKey: DayKeySchema,
});
export type StudySessionStartResponse = z.infer<typeof StudySessionStartResponseSchema>;

export const HeartbeatRequestSchema = z.object({
  sessionId: z.string().min(1),
  activeMsDelta: z.number().int().nonnegative(),
  visible: z.boolean(),
});
export type HeartbeatRequest = z.infer<typeof HeartbeatRequestSchema>;

export const HeartbeatResponseSchema = z.object({
  ok: z.literal(true),
  serverNow: IsoDateTimeSchema,
  dayKey: DayKeySchema,
});
export type HeartbeatResponse = z.infer<typeof HeartbeatResponseSchema>;

export const StudySessionEndRequestSchema = z.object({
  sessionId: z.string().min(1),
  activeMs: z.number().int().nonnegative(),
});
export type StudySessionEndRequest = z.infer<typeof StudySessionEndRequestSchema>;

/* ---------- 统计 ---------- */

export const StatsTodaySchema = z.object({
  dayKey: DayKeySchema,
  activeMs: z.number().nonnegative(),
  questionMs: z.number().nonnegative(),
  answered: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  cap: z.number().int().positive(),
  streakDays: z.number().int().nonnegative(),
});
export type StatsToday = z.infer<typeof StatsTodaySchema>;

export const StatsWeekDaySchema = z.object({
  dayKey: DayKeySchema,
  activeMs: z.number().nonnegative(),
  questionMs: z.number().nonnegative(),
  answered: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
});
export type StatsWeekDay = z.infer<typeof StatsWeekDaySchema>;

export const StatsWeekSchema = z.object({
  fromDayKey: DayKeySchema,
  toDayKey: DayKeySchema,
  days: z.array(StatsWeekDaySchema),
  totals: z.object({
    activeMs: z.number().nonnegative(),
    questionMs: z.number().nonnegative(),
    answered: z.number().int().nonnegative(),
    correct: z.number().int().nonnegative(),
  }),
});
export type StatsWeek = z.infer<typeof StatsWeekSchema>;

export const QuestionStatSchema = z.object({
  questionId: z.string().min(1),
  attempts: z.number().int().nonnegative(),
  wrong: z.number().int().nonnegative(),
  errorRate: z.number().min(0).max(1),
  lastWrongAt: IsoDateTimeSchema.nullable(),
});
export type QuestionStat = z.infer<typeof QuestionStatSchema>;

export const QuestionStatsResponseSchema = z.array(QuestionStatSchema);
export type QuestionStatsResponse = z.infer<typeof QuestionStatsResponseSchema>;

export const MistakeSchema = z.object({
  questionId: z.string().min(1),
  wrongCount: z.number().int().nonnegative(),
  lastWrongAt: IsoDateTimeSchema.nullable(),
});
export type Mistake = z.infer<typeof MistakeSchema>;

export const MistakesResponseSchema = z.array(MistakeSchema);
export type MistakesResponse = z.infer<typeof MistakesResponseSchema>;

export const RecentSearchSchema = z.object({
  query: z.string(),
  count: z.number().int().nonnegative(),
  lastAt: IsoDateTimeSchema,
});
export type RecentSearch = z.infer<typeof RecentSearchSchema>;

export const RecentSearchesResponseSchema = z.array(RecentSearchSchema);
export type RecentSearchesResponse = z.infer<typeof RecentSearchesResponseSchema>;

export const SearchLogRequestSchema = z.object({
  query: z.string().min(1).max(100),
});
export type SearchLogRequest = z.infer<typeof SearchLogRequestSchema>;

/* ---------- 图钉 ---------- */

export const PinTargetTypeSchema = z.enum(['question', 'kp']);
export type PinTargetType = z.infer<typeof PinTargetTypeSchema>;

export const PinSchema = z.object({
  id: z.string().min(1),
  targetType: PinTargetTypeSchema,
  targetId: z.string().min(1),
  createdAt: IsoDateTimeSchema,
});
export type Pin = z.infer<typeof PinSchema>;

export const PinsResponseSchema = z.array(PinSchema);
export type PinsResponse = z.infer<typeof PinsResponseSchema>;

export const PinCreateRequestSchema = z.object({
  targetType: PinTargetTypeSchema,
  targetId: z.string().min(1),
});
export type PinCreateRequest = z.infer<typeof PinCreateRequestSchema>;

export const PinCreateResponseSchema = z.object({ pin: PinSchema });
export type PinCreateResponse = z.infer<typeof PinCreateResponseSchema>;

/* ---------- 内部 cron ---------- */

export const CronDailyRollResponseSchema = z.object({
  dayKey: DayKeySchema,
  users: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  evicted: z.number().int().nonnegative(),
});
export type CronDailyRollResponse = z.infer<typeof CronDailyRollResponseSchema>;

export { OkResponseSchema };
