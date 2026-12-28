import { z } from 'zod';
import { DayKeySchema, IsoDateTimeSchema, OkResponseSchema, SubjectIdSchema } from './common';

/**
 * v2：复盘 / 遗忘曲线 / 手动遗忘标记（docs/08 §4.2）。
 */
export const InsightsOverviewQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
});
export type InsightsOverviewQuery = z.infer<typeof InsightsOverviewQuerySchema>;

export const InsightsDailySchema = z.object({
  dayKey: DayKeySchema,
  reviews: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  studyMs: z.number().int().nonnegative(),
});
export type InsightsDaily = z.infer<typeof InsightsDailySchema>;

export const InsightsRecentKpSchema = z.object({
  kpId: z.string().min(1),
  title: z.string(),
  subject: SubjectIdSchema,
  lastReviewedAt: IsoDateTimeSchema.nullable(),
  stability: z.number().nonnegative(),
  retrievability: z.number().min(0).max(1),
});
export type InsightsRecentKp = z.infer<typeof InsightsRecentKpSchema>;

export const InsightsDueForecastSchema = z.object({
  dayKey: DayKeySchema,
  count: z.number().int().nonnegative(),
});
export type InsightsDueForecast = z.infer<typeof InsightsDueForecastSchema>;

export const InsightsOverviewResponseSchema = z.object({
  dayKey: DayKeySchema,
  streakDays: z.number().int().nonnegative(),
  learnedKpCount: z.number().int().nonnegative(),
  reviewedToday: z.number().int().nonnegative(),
  daily: z.array(InsightsDailySchema),
  recent: z.array(InsightsRecentKpSchema),
  dueForecast: z.array(InsightsDueForecastSchema),
});
export type InsightsOverviewResponse = z.infer<typeof InsightsOverviewResponseSchema>;

export const ForgettingQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ForgettingQuery = z.infer<typeof ForgettingQuerySchema>;

export const ForgettingSeriesPointSchema = z.object({
  day: z.number().int().nonnegative(),
  retention: z.number().min(0).max(1),
});
export type ForgettingSeriesPoint = z.infer<typeof ForgettingSeriesPointSchema>;

export const ForgetMarkKindSchema = z.enum(['forgot', 'fuzzy']);
export type ForgetMarkKind = z.infer<typeof ForgetMarkKindSchema>;

export const ForgetMarkRecordSchema = z.object({
  kind: ForgetMarkKindSchema,
  at: IsoDateTimeSchema,
  eventId: z.string().min(1),
});
export type ForgetMarkRecord = z.infer<typeof ForgetMarkRecordSchema>;

export const ForgettingItemSchema = z.object({
  kpId: z.string().min(1),
  title: z.string(),
  subject: SubjectIdSchema,
  stability: z.number().nonnegative(),
  lastReviewAt: IsoDateTimeSchema.nullable(),
  retrievability: z.number().min(0).max(1),
  nextDueAt: IsoDateTimeSchema.nullable(),
  questionCount: z.number().int().nonnegative(),
  learned: z.boolean(),
  marks: z.array(ForgetMarkRecordSchema),
  series: z.array(ForgettingSeriesPointSchema),
});
export type ForgettingItem = z.infer<typeof ForgettingItemSchema>;

export const InsightsForgettingResponseSchema = z.object({
  dayKey: DayKeySchema,
  items: z.array(ForgettingItemSchema),
});
export type InsightsForgettingResponse = z.infer<typeof InsightsForgettingResponseSchema>;

export const ForgetMarkRequestSchema = z.object({
  kpId: z.string().min(1),
  kind: ForgetMarkKindSchema,
});
export type ForgetMarkRequest = z.infer<typeof ForgetMarkRequestSchema>;

export const ForgetMarkResponseSchema = z.object({
  kpId: z.string().min(1),
  stability: z.number().nonnegative(),
  retrievability: z.number().min(0).max(1),
  nextDueAt: IsoDateTimeSchema.nullable(),
  eventId: z.string().min(1),
  adjustedQuestions: z.number().int().nonnegative(),
});
export type ForgetMarkResponse = z.infer<typeof ForgetMarkResponseSchema>;

/** DELETE /api/insights/forget/:eventId → { ok: true }。 */
export const ForgetRevertResponseSchema = OkResponseSchema;
export type ForgetRevertResponse = z.infer<typeof ForgetRevertResponseSchema>;
