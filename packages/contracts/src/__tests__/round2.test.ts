import { describe, expect, it } from 'vitest';
import {
  FIXTURE_FEYNMAN_REVIEW,
  FIXTURE_FORGETTING,
  FIXTURE_INSIGHTS_OVERVIEW,
  FIXTURE_KP,
  FIXTURE_KP_DEBT,
  FeynmanNoteCreateRequestSchema,
  FeynmanNotesResponseSchema,
  FeynmanReviewRequestSchema,
  FeynmanReviewResponseSchema,
  ForgetMarkRequestSchema,
  ForgetMarkResponseSchema,
  ForgettingItemSchema,
  InsightsForgettingResponseSchema,
  InsightsOverviewResponseSchema,
  KbDocSchema,
  KbIndexSchema,
  KbManifestSchema,
  KnowledgePointSchema,
  OutlineFileSchema,
  SUBJECT_IDS,
  SubjectIdSchema,
} from '../index';

const minimalKp = {
  id: 'kp.accounting.min',
  subject: 'accounting',
  title: '最小 KP',
  chapterId: 'ch1',
  parentId: null,
  order: 1,
  summary: '摘要',
  blocks: [{ kind: 'text', text: '正文' }],
  examWeight: 0.5,
  tags: [],
  sources: [{ sourceId: 'src.x', locator: '第一章' }],
  confidence: FIXTURE_KP.confidence,
  status: 'published',
  updatedAt: '2026-12-28T00:00:00.000Z',
};

describe('contracts v2', () => {
  it('7 个学科 id 合法，旧学科仍在', () => {
    expect(SUBJECT_IDS).toEqual([
      'accounting',
      'audit',
      'fm',
      'tax',
      'law',
      'strategy-risk',
      'comprehensive',
    ]);
    for (const id of SUBJECT_IDS) expect(SubjectIdSchema.parse(id)).toBe(id);
    expect(() => SubjectIdSchema.parse('nope')).toThrow();
  });

  it('旧 KP 缺省新字段时被 default 填充', () => {
    const parsed = KnowledgePointSchema.parse(minimalKp);
    expect(parsed.aliases).toEqual([]);
    expect(parsed.sectionId).toBeNull();
    expect(parsed.examVariants).toEqual([]);
    expect(parsed.examples).toEqual([]);
    expect(parsed.relations).toEqual([]);
    expect(parsed.quotes).toEqual([]);
  });

  it('v2 KP 夹具：借贷记账法可被解析，含别名与考点变种', () => {
    const parsed = KnowledgePointSchema.parse(FIXTURE_KP_DEBT);
    expect(parsed.title).toBe('借贷记账法');
    expect(parsed.aliases).toContain('复式记账');
    expect(parsed.examVariants.length).toBeGreaterThanOrEqual(1);
    expect(parsed.examVariants[0].kind).toBe('judgment');
    expect(parsed.examples.length).toBeGreaterThanOrEqual(1);
    expect(parsed.relations[0].type).toBe('prereq');
    expect(parsed.quotes[0].sourceId).toBeTruthy();
  });

  it('关系类型只允许 5 种，变种 kind 只允许 6 种', () => {
    const base = FIXTURE_KP;
    expect(() =>
      KnowledgePointSchema.parse({ ...base, relations: [{ type: 'bad', target: 'x' }] }),
    ).toThrow();
    expect(() =>
      KnowledgePointSchema.parse({
        ...base,
        examVariants: [{ id: 'e', title: 't', kind: 'bad' }],
      }),
    ).toThrow();
    for (const type of ['prereq', 'next', 'contrast', 'confuse', 'apply']) {
      expect(
        KnowledgePointSchema.parse({ ...base, relations: [{ type, target: 'x' }] }).relations[0]
          .type,
      ).toBe(type);
    }
  });

  it('outline.json schema 可用', () => {
    const outline = OutlineFileSchema.parse({
      schemaVersion: 1,
      sourceId: 'src.cicpa-2026-syllabus',
      generatedAt: '2026-12-28T00:00:00.000Z',
      subjects: [
        {
          id: 'accounting',
          title: '会计学',
          chapters: [
            {
              id: 'ch01',
              title: '总论',
              order: 1,
              sections: [
                {
                  id: 'ch01-s01',
                  title: '会计概述',
                  order: 1,
                  topics: [
                    {
                      id: 'ch01-s01-t01',
                      title: '会计基本假设',
                      requirement: '掌握',
                      kpId: 'kp.accounting.basic-assumptions',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(outline.subjects[0].chapters[0].sections[0].topics[0].kpId).toBe(
      'kp.accounting.basic-assumptions',
    );
    expect(() =>
      OutlineFileSchema.parse({ ...outline, schemaVersion: 2 }),
    ).toThrow();
  });

  it('「专业」知识库 index / doc / manifest schema 可用', () => {
    const index = KbIndexSchema.parse({
      version: '0.1.0',
      generatedAt: '2026-12-28T00:00:00.000Z',
      sources: [
        {
          id: 'src.cicpa-2026-syllabus',
          title: '2026 年注册会计师全国统一考试大纲',
          publisher: '中国注册会计师协会',
          kind: 'syllabus',
          tier: 1,
          url: 'https://cicpa.org.cn/',
          accessedAt: '2026-12-28',
          licenseNote: '官方公开发布，引用请注明出处',
        },
      ],
      docs: [
        {
          docId: 'doc.cicpa-2026-syllabus',
          sourceId: 'src.cicpa-2026-syllabus',
          title: '专业阶段考试大纲',
          url: 'https://cicpa.org.cn/',
          bytes: 1000,
          sha256: 'a'.repeat(64),
        },
      ],
      changelog: [{ version: '0.1.0', date: '2026-12-28', summary: '初始版本' }],
    });
    expect(index.docs).toHaveLength(1);

    const doc = KbDocSchema.parse({
      docId: 'doc.cicpa-2026-syllabus',
      sourceId: 'src.cicpa-2026-syllabus',
      title: '专业阶段考试大纲',
      url: 'https://cicpa.org.cn/',
      fetchedAt: '2026-12-28T00:00:00.000Z',
      contentType: 'text/plain',
      sha256: 'b'.repeat(64),
      text: '会计第一章……',
      sections: [{ anchor: 's1', heading: '第一章 总论', text: '……' }],
    });
    expect(doc.sections[0].heading).toBe('第一章 总论');

    const manifest = KbManifestSchema.parse({
      schemaVersion: 1,
      name: '专业',
      version: '0.1.0',
      revision: `sha256:${'c'.repeat(64)}`,
      builtAt: '2026-12-28T00:00:00.000Z',
      counts: { sources: 1, docs: 1, versions: 1 },
      files: [{ path: 'sources.json', sha256: 'a'.repeat(64), bytes: 10 }],
    });
    expect(manifest.name).toBe('专业');
  });

  it('复盘 DTO：overview / forgetting / forget mark 可解析', () => {
    expect(InsightsOverviewResponseSchema.parse(FIXTURE_INSIGHTS_OVERVIEW)).toEqual(
      FIXTURE_INSIGHTS_OVERVIEW,
    );
    expect(InsightsForgettingResponseSchema.parse(FIXTURE_FORGETTING)).toEqual(
      FIXTURE_FORGETTING,
    );
    expect(ForgettingItemSchema.parse(FIXTURE_FORGETTING.items[0]).learned).toBe(true);
    expect(ForgetMarkRequestSchema.parse({ kpId: 'kp.x', kind: 'forgot' }).kind).toBe(
      'forgot',
    );
    expect(() => ForgetMarkRequestSchema.parse({ kpId: 'kp.x', kind: 'nope' })).toThrow();
    const mark = ForgetMarkResponseSchema.parse({
      kpId: FIXTURE_KP.id,
      stability: 1.12,
      retrievability: 0.55,
      nextDueAt: '2026-12-28T02:00:00.000Z',
      eventId: 'evt-1',
      adjustedQuestions: 3,
    });
    expect(mark.adjustedQuestions).toBe(3);
    expect(FIXTURE_FORGETTING.items[0].series.length).toBeGreaterThan(0);
  });

  it('费曼 DTO：review / notes 可解析', () => {
    expect(FeynmanReviewResponseSchema.parse(FIXTURE_FEYNMAN_REVIEW)).toEqual(
      FIXTURE_FEYNMAN_REVIEW,
    );
    const req = FeynmanReviewRequestSchema.parse({
      kpId: FIXTURE_KP_DEBT.id,
      kpTitle: FIXTURE_KP_DEBT.title,
      kpSummary: FIXTURE_KP_DEBT.summary,
      text: '借贷记账法就是有借必有贷，借贷必相等。',
    });
    expect(req.text).toContain('借贷');
    const note = FeynmanNoteCreateRequestSchema.parse({
      kpId: FIXTURE_KP_DEBT.id,
      text: '我的讲解',
      score: 78,
      review: FIXTURE_FEYNMAN_REVIEW,
    });
    expect(note.review?.verdict).toBe('partial');
    const notes = FeynmanNotesResponseSchema.parse({
      items: [
        {
          id: 'note-1',
          kpId: FIXTURE_KP_DEBT.id,
          text: '我的讲解',
          score: 78,
          review: FIXTURE_FEYNMAN_REVIEW,
          createdAt: '2026-12-28T03:00:00.000Z',
        },
      ],
    });
    expect(notes.items[0].review?.model).toBe('deepseek-flash');
    expect(() =>
      FeynmanReviewResponseSchema.parse({ ...FIXTURE_FEYNMAN_REVIEW, score: 101 }),
    ).toThrow();
  });
});
