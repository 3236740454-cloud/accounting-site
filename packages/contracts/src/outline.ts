import { z } from 'zod';
import { IsoDateTimeSchema, SubjectIdSchema } from './common';

/**
 * v2：考纲树 outline.json（docs/08 §1.3）。
 * 结构：subjects[].chapters[].sections[].topics[]；每考点一个 kpId。
 */
export const OutlineRequirementSchema = z.enum(['掌握', '熟悉', '了解']);
export type OutlineRequirement = z.infer<typeof OutlineRequirementSchema>;

export const OutlineTopicSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  requirement: OutlineRequirementSchema.optional(),
  kpId: z.string().min(1),
});
export type OutlineTopic = z.infer<typeof OutlineTopicSchema>;

export const OutlineSectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  order: z.number().int(),
  topics: z.array(OutlineTopicSchema),
});
export type OutlineSection = z.infer<typeof OutlineSectionSchema>;

export const OutlineChapterSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  order: z.number().int(),
  sections: z.array(OutlineSectionSchema),
});
export type OutlineChapter = z.infer<typeof OutlineChapterSchema>;

export const OutlineSubjectSchema = z.object({
  id: SubjectIdSchema,
  title: z.string().min(1),
  chapters: z.array(OutlineChapterSchema),
});
export type OutlineSubject = z.infer<typeof OutlineSubjectSchema>;

export const OutlineFileSchema = z.object({
  schemaVersion: z.literal(1),
  sourceId: z.string().min(1),
  generatedAt: IsoDateTimeSchema,
  subjects: z.array(OutlineSubjectSchema),
});
export type OutlineFile = z.infer<typeof OutlineFileSchema>;
