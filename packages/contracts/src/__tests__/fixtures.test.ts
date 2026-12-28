import { describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  CardStateDTOSchema,
  DEFAULT_SETTINGS,
  FIXTURE_CARD_STATE,
  FIXTURE_KP,
  FIXTURE_MANIFEST,
  FIXTURE_QUESTION,
  FIXTURE_SETTINGS,
  FIXTURE_SUBJECTS,
  FIXTURE_TODAY,
  FIXTURE_USER,
  KnowledgePointSchema,
  ManifestSchema,
  mergeSettings,
  QuestionSchema,
  ReviewRequestSchema,
  ReviewResponseSchema,
  SettingsSchema,
  SubjectFileSchema,
  TodayDTOSchema,
  UserDTOSchema,
} from '../index';

describe('contracts fixtures', () => {
  it('settings default 与合并规则', () => {
    expect(SettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(FIXTURE_SETTINGS).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ recallMode: false, theme: 'dark' })).toEqual({
      ...DEFAULT_SETTINGS,
      recallMode: false,
      theme: 'dark',
    });
    expect(mergeSettings({ dailyCap: -1 })).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('KnowledgePoint / Question 夹具可被 schema 解析', () => {
    expect(KnowledgePointSchema.parse(FIXTURE_KP)).toEqual(FIXTURE_KP);
    expect(QuestionSchema.parse(FIXTURE_QUESTION)).toEqual(FIXTURE_QUESTION);
  });

  it('队列与卡片 DTO 夹具合法', () => {
    expect(CardStateDTOSchema.parse(FIXTURE_CARD_STATE)).toEqual(FIXTURE_CARD_STATE);
    expect(TodayDTOSchema.parse(FIXTURE_TODAY)).toEqual(FIXTURE_TODAY);
  });

  it('用户、学科、manifest 夹具合法', () => {
    expect(UserDTOSchema.parse(FIXTURE_USER)).toEqual(FIXTURE_USER);
    expect(AuthResponseSchema.parse({ user: FIXTURE_USER }).user.id).toBe(FIXTURE_USER.id);
    expect(FIXTURE_SUBJECTS.map((s) => SubjectFileSchema.parse(s))).toEqual(FIXTURE_SUBJECTS);
    expect(ManifestSchema.parse(FIXTURE_MANIFEST)).toEqual(FIXTURE_MANIFEST);
  });

  it('ReviewRequest / ReviewResponse schema 可用', () => {
    const req = ReviewRequestSchema.parse({
      questionId: FIXTURE_QUESTION.id,
      queueItemId: FIXTURE_TODAY.items[0].queueItemId,
      rating: 3,
      correct: true,
      elapsedMs: 42000,
      idempotencyKey: 'idem-1',
    });
    expect(req.rating).toBe(3);
    expect(() => ReviewRequestSchema.parse({ ...req, rating: 5 })).toThrow();

    const res = ReviewResponseSchema.parse({
      ok: true,
      replayed: false,
      state: FIXTURE_CARD_STATE,
      nextDueAt: '2026-12-29T16:00:00.000Z',
      today: { dayKey: '2026-12-28', answered: 1, cap: 150 },
    });
    expect(res.today.answered).toBe(1);
  });
});
