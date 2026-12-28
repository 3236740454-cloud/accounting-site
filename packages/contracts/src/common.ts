import { z } from 'zod';

/** 七个同级分区：CPA 专业阶段 6 科 + 综合素质（v2，docs/08 §1.1）。 */
export const SUBJECT_IDS = [
  'accounting',
  'audit',
  'fm',
  'tax',
  'law',
  'strategy-risk',
  'comprehensive',
] as const;
export const SubjectIdSchema = z.enum(SUBJECT_IDS);
export type SubjectId = z.infer<typeof SubjectIdSchema>;
/** 兼容别名：Subject 即 SubjectId。 */
export type Subject = SubjectId;

/** FSRS 评分：1 Again / 2 Hard / 3 Good / 4 Easy。 */
export const RatingSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type Rating = z.infer<typeof RatingSchema>;

/** 队列项来源。 */
export const QueueOriginSchema = z.enum(['review', 'new', 'pin', 'search', 'mistake']);
export type QueueOrigin = z.infer<typeof QueueOriginSchema>;

/** 队列项状态。 */
export const QueueStatusSchema = z.enum(['pending', 'done', 'skipped', 'evicted']);
export type QueueStatus = z.infer<typeof QueueStatusSchema>;

/** 服务端 Asia/Shanghai 日界得到的 YYYY-MM-DD。 */
export const DayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dayKey must be YYYY-MM-DD');
export type DayKey = z.infer<typeof DayKeySchema>;

/** ISO-8601 UTC 时间字符串。 */
export const IsoDateTimeSchema = z.string().min(1);
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHORIZED',
  'BAD_CREDENTIALS',
  'FORBIDDEN',
  'NOT_FOUND',
  'EMAIL_TAKEN',
  'CONFLICT',
  'UNPROCESSABLE',
  'RATE_LIMITED',
  'INTERNAL',
  // v2（docs/08 §4.2）
  'NO_LEARNING',
  'LLM_UNAVAILABLE',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** 统一错误体。 */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** 空请求体 {}。 */
export const EmptyRequestSchema = z.object({});
export type EmptyRequest = z.infer<typeof EmptyRequestSchema>;

/** GET /api/health。 */
export const HealthResponseSchema = z.object({ ok: z.literal(true), time: IsoDateTimeSchema });
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** 通用 { ok: true } 响应。 */
export const OkResponseSchema = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof OkResponseSchema>;
