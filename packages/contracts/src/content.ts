import { z } from 'zod';
import { IsoDateTimeSchema, SubjectIdSchema } from './common';

/** 内容发布状态；自动入队仅允许 published（I-11）。 */
export const ContentStatusSchema = z.enum(['published', 'review', 'draft']);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const ConfidenceLevelSchema = z.enum(['verified', 'review', 'draft']);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

export const ConfidenceDimsSchema = z.object({
  sourceLevel: z.number().min(0).max(1),
  examCorroboration: z.number().min(0).max(1),
  timeliness: z.number().min(0).max(1),
  crossSource: z.number().min(0).max(1),
});
export type ConfidenceDims = z.infer<typeof ConfidenceDimsSchema>;

/** 四维置信度（04 §3）。score >= 0.65 才可进入自动队列。 */
export const ConfidenceDTOSchema = z.object({
  score: z.number().min(0).max(1),
  dims: ConfidenceDimsSchema,
  level: ConfidenceLevelSchema,
  computedAt: IsoDateTimeSchema,
});
export type ConfidenceDTO = z.infer<typeof ConfidenceDTOSchema>;

export const ContentSourceRefSchema = z.object({
  sourceId: z.string().min(1),
  locator: z.string().min(1),
});
export type ContentSourceRef = z.infer<typeof ContentSourceRefSchema>;

export const ContentBlockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({ kind: z.literal('formula'), latex: z.string(), text: z.string().optional() }),
  z.object({
    kind: z.literal('table'),
    headers: z.array(z.string()),
    rows: z.array(z.array(z.string())),
  }),
  z.object({
    kind: z.literal('callout'),
    tone: z.enum(['warn', 'tip', 'trap']),
    text: z.string(),
  }),
  z.object({
    kind: z.literal('case'),
    title: z.string(),
    text: z.string(),
    anchor: z.string().optional(),
  }),
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const KnowledgePointSchema = z.object({
  id: z.string().min(1),
  subject: SubjectIdSchema,
  title: z.string().min(1),
  chapterId: z.string().min(1),
  parentId: z.string().nullable(),
  order: z.number(),
  summary: z.string().max(200),
  blocks: z.array(ContentBlockSchema),
  examWeight: z.number().min(0).max(1),
  tags: z.array(z.string()),
  sources: z.array(ContentSourceRefSchema).min(1),
  confidence: ConfidenceDTOSchema,
  status: ContentStatusSchema,
  updatedAt: IsoDateTimeSchema,
});
export type KnowledgePointDTO = z.infer<typeof KnowledgePointSchema>;
/** 02 §2 命名别名。 */
export const KnowledgePointDTOSchema = KnowledgePointSchema;

export const QuestionTypeSchema = z.enum(['single', 'multiple', 'judge']);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QuestionOptionSchema = z.object({
  key: z.string().min(1),
  text: z.string().min(1),
});
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

export const QuestionSchema = z.object({
  id: z.string().min(1),
  subject: SubjectIdSchema,
  kpIds: z.array(z.string().min(1)).min(1),
  type: QuestionTypeSchema,
  stem: z.string().min(1),
  options: z.array(QuestionOptionSchema).min(2).max(6),
  answer: z.array(z.string().min(1)).min(1),
  explanation: z.string().min(1),
  difficulty: z.number().int().min(1).max(5),
  expectedSeconds: z.number().int().positive(),
  examWeight: z.number().min(0).max(1),
  examRefs: z.array(z.string()),
  sources: z.array(ContentSourceRefSchema).min(1),
  confidence: ConfidenceDTOSchema,
  status: ContentStatusSchema,
  tags: z.array(z.string()),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type QuestionDTO = z.infer<typeof QuestionSchema>;
/** 02 §2 命名别名。 */
export const QuestionDTOSchema = QuestionSchema;

export const SubjectFileSchema = z.object({
  id: SubjectIdSchema,
  title: z.string().min(1),
  order: z.number().int(),
  role: z.enum(['main', 'branch', 'system']),
});
export type SubjectInfo = z.infer<typeof SubjectFileSchema>;
export const SubjectInfoSchema = SubjectFileSchema;

export const SubjectsFileSchema = z.array(SubjectFileSchema);
export type SubjectsFile = z.infer<typeof SubjectsFileSchema>;

export const ChapterSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  order: z.number().int(),
  kpIds: z.array(z.string().min(1)),
});
export type Chapter = z.infer<typeof ChapterSchema>;

export const SubjectIndexSchema = z.object({
  subjectId: SubjectIdSchema,
  chapters: z.array(ChapterSchema),
});
export type SubjectIndex = z.infer<typeof SubjectIndexSchema>;

export const ManifestFileSchema = z.object({
  path: z.string().min(1),
  sha256: z.string().min(1),
  bytes: z.number().int().nonnegative(),
});
export type ManifestFile = z.infer<typeof ManifestFileSchema>;

export const ManifestSchema = z.object({
  schemaVersion: z.literal(1),
  revision: z.string().min(1),
  builtAt: IsoDateTimeSchema,
  counts: z.object({
    subjects: z.number().int().nonnegative(),
    kps: z.number().int().nonnegative(),
    questions: z.number().int().nonnegative(),
  }),
  files: z.array(ManifestFileSchema),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export const SynonymsFileSchema = z.object({
  version: z.number().int(),
  map: z.record(z.array(z.string())),
});
export type SynonymsFile = z.infer<typeof SynonymsFileSchema>;

export const SourceKindSchema = z.enum(['official', 'textbook', 'cpa-material', 'third-party', 'other']);
export type SourceKind = z.infer<typeof SourceKindSchema>;

export const SourceLedgerEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  publisher: z.string().min(1),
  kind: SourceKindSchema,
  tier: SourceKindSchema,
  publishedAt: z.string(),
  url: z.string().optional(),
  accessedAt: z.string(),
  note: z.string().optional(),
});
export type SourceLedgerEntry = z.infer<typeof SourceLedgerEntrySchema>;

export const SourcesFileSchema = z.object({
  sources: z.array(SourceLedgerEntrySchema),
});
export type SourcesFile = z.infer<typeof SourcesFileSchema>;

export const MonitorStatusSchema = z.enum(['pending', 'processed', 'skipped']);
export type MonitorStatus = z.infer<typeof MonitorStatusSchema>;

export const MonitorItemSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  url: z.string(),
  title: z.string(),
  discoveredAt: IsoDateTimeSchema,
  status: MonitorStatusSchema,
  changeSummary: z.string(),
  affectedKpIds: z.array(z.string()),
});
export type MonitorItem = z.infer<typeof MonitorItemSchema>;

export const MonitorQueueSchema = z.object({
  lastRunAt: IsoDateTimeSchema.nullable(),
  nextDueAt: IsoDateTimeSchema.nullable(),
  items: z.array(MonitorItemSchema),
});
export type MonitorQueue = z.infer<typeof MonitorQueueSchema>;
