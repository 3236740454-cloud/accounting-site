import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * v2：「专业」知识库（独立仓库 zhuanye-kb）与站内快照 kb/（docs/08 §1.4）。
 */
export const KbSourceKindSchema = z.enum([
  'syllabus',
  'law',
  'standard',
  'textbook',
  'guide',
  'exam',
  'article',
  'other',
]);
export type KbSourceKind = z.infer<typeof KbSourceKindSchema>;

export const KbTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type KbTier = z.infer<typeof KbTierSchema>;

/** 来源条目（sources.json / kb/index.json 共用）。 */
export const KbSourceEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  publisher: z.string().min(1),
  kind: KbSourceKindSchema,
  tier: KbTierSchema,
  publishedAt: z.string().optional(),
  edition: z.string().optional(),
  url: z.string().min(1),
  accessedAt: z.string().min(1),
  licenseNote: z.string(),
  docId: z.string().min(1).optional(),
});
export type KbSourceEntry = z.infer<typeof KbSourceEntrySchema>;

/** 原文文档（docs/<docId>.json）。 */
export const KbDocSectionSchema = z.object({
  anchor: z.string(),
  heading: z.string(),
  text: z.string(),
});
export type KbDocSection = z.infer<typeof KbDocSectionSchema>;

export const KbDocSchema = z.object({
  docId: z.string().min(1),
  sourceId: z.string().min(1),
  title: z.string().min(1),
  url: z.string().min(1),
  fetchedAt: IsoDateTimeSchema,
  contentType: z.string().min(1),
  sha256: z.string().min(1),
  text: z.string(),
  sections: z.array(KbDocSectionSchema),
});
export type KbDoc = z.infer<typeof KbDocSchema>;

/** 站内快照 kb/index.json。 */
export const KbIndexDocSchema = z.object({
  docId: z.string().min(1),
  sourceId: z.string().min(1),
  title: z.string().min(1),
  url: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().min(1),
});
export type KbIndexDoc = z.infer<typeof KbIndexDocSchema>;

export const KbChangelogEntrySchema = z.object({
  version: z.string().min(1),
  date: z.string().min(1),
  summary: z.string().min(1),
});
export type KbChangelogEntry = z.infer<typeof KbChangelogEntrySchema>;

export const KbIndexSchema = z.object({
  version: z.string().min(1),
  generatedAt: IsoDateTimeSchema,
  sources: z.array(KbSourceEntrySchema),
  docs: z.array(KbIndexDocSchema),
  changelog: z.array(KbChangelogEntrySchema),
});
export type KbIndex = z.infer<typeof KbIndexSchema>;

/** 独立仓库 zhuanye-kb/manifest.json。 */
export const KbManifestSchema = z.object({
  schemaVersion: z.literal(1),
  name: z.literal('专业'),
  version: z.string().min(1),
  revision: z.string().min(1),
  builtAt: IsoDateTimeSchema,
  counts: z.object({
    sources: z.number().int().nonnegative(),
    docs: z.number().int().nonnegative(),
    versions: z.number().int().nonnegative(),
  }),
  files: z.array(
    z.object({
      path: z.string().min(1),
      sha256: z.string().min(1),
      bytes: z.number().int().nonnegative(),
    }),
  ),
});
export type KbManifest = z.infer<typeof KbManifestSchema>;

/** 独立仓库 zhuanye-kb/versions/<x.y.z>.json。 */
export const KbVersionRecordSchema = z.object({
  version: z.string().min(1),
  date: z.string().min(1),
  addedSources: z.array(z.string()),
  updatedSources: z.array(z.string()),
  removedSources: z.array(z.string()),
  addedDocs: z.array(z.string()),
  updatedDocs: z.array(z.string()),
  notes: z.string(),
});
export type KbVersionRecord = z.infer<typeof KbVersionRecordSchema>;

/** 独立仓库 zhuanye-kb/changes/changes.jsonl 的每行。 */
export const KbChangeRecordSchema = z.object({
  version: z.string().min(1),
  date: z.string().min(1),
  type: z.enum(['add', 'update', 'remove']),
  target: z.enum(['source', 'doc']),
  id: z.string().min(1),
  summary: z.string().min(1),
});
export type KbChangeRecord = z.infer<typeof KbChangeRecordSchema>;
