import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * v2：费曼学习模式（docs/08 §4.2 / §5.3）。
 */
export const FeynmanVerdictSchema = z.enum(['solid', 'partial', 'weak']);
export type FeynmanVerdict = z.infer<typeof FeynmanVerdictSchema>;

export const FeynmanReviewRequestSchema = z.object({
  kpId: z.string().min(1),
  kpTitle: z.string().min(1),
  kpSummary: z.string(),
  text: z.string().min(1),
});
export type FeynmanReviewRequest = z.infer<typeof FeynmanReviewRequestSchema>;

export const FeynmanReviewResponseSchema = z.object({
  score: z.number().int().min(0).max(100),
  verdict: FeynmanVerdictSchema,
  strengths: z.array(z.string()),
  gaps: z.array(z.string()),
  suggestions: z.array(z.string()),
  model: z.string().min(1),
});
export type FeynmanReviewResponse = z.infer<typeof FeynmanReviewResponseSchema>;

export const FeynmanNoteSchema = z.object({
  id: z.string().min(1),
  kpId: z.string().min(1),
  text: z.string(),
  score: z.number().int().min(0).max(100).nullable(),
  review: FeynmanReviewResponseSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type FeynmanNote = z.infer<typeof FeynmanNoteSchema>;

export const FeynmanNoteCreateRequestSchema = z.object({
  kpId: z.string().min(1),
  text: z.string().min(1),
  score: z.number().int().min(0).max(100).nullable().optional(),
  review: FeynmanReviewResponseSchema.nullable().optional(),
});
export type FeynmanNoteCreateRequest = z.infer<typeof FeynmanNoteCreateRequestSchema>;

export const FeynmanNotesResponseSchema = z.object({
  items: z.array(FeynmanNoteSchema),
});
export type FeynmanNotesResponse = z.infer<typeof FeynmanNotesResponseSchema>;

export const FeynmanNoteCreateResponseSchema = z.object({
  id: z.string().min(1),
});
export type FeynmanNoteCreateResponse = z.infer<typeof FeynmanNoteCreateResponseSchema>;

export const FeynmanNotesQuerySchema = z.object({
  kpId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type FeynmanNotesQuery = z.infer<typeof FeynmanNotesQuerySchema>;
