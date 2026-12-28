import {
  FIXTURE_CARD_STATE,
  FIXTURE_KP,
  FIXTURE_QUESTION,
  FIXTURE_SETTINGS,
  FIXTURE_SUBJECTS,
  FIXTURE_USER,
} from '@accounting/contracts';
import type {
  AuthResponse,
  CardStateDTO,
  ContentBlock,
  ContentSourceRef,
  FeynmanNote,
  FeynmanNoteCreateRequest,
  FeynmanNoteCreateResponse,
  FeynmanNotesResponse,
  FeynmanReviewRequest,
  FeynmanReviewResponse,
  ForgetMarkRequest,
  ForgetMarkResponse,
  ForgetRevertResponse,
  HeartbeatRequest,
  HeartbeatResponse,
  HealthResponse,
  InsightsForgettingResponse,
  InsightsOverviewResponse,
  KnowledgePointDTO,
  MeResponse,
  MistakesResponse,
  OkResponse,
  Pin,
  PinCreateRequest,
  PinCreateResponse,
  PinsResponse,
  QuestionDTO,
  QuestionStatsResponse,
  QueueAddRequest,
  QueueAddResponse,
  QueueItemDTO,
  QueueServeRequest,
  QueueSkipRequest,
  RecentSearchesResponse,
  RegisterRequest,
  ReviewRequest,
  ReviewResponse,
  SettingsDTO,
  StatsToday,
  StatsWeek,
  StatsWeekDay,
  StudySessionEndRequest,
  StudySessionStartResponse,
  TodayDTO,
} from '@accounting/contracts';
import type { ApiClient } from '../../lib/api';
import type { ContentSnapshot, ContentState } from '../../lib/content';
import type { ContentStateLike } from './types';

const DAY_KEY = '2026-12-28';
const SERVER_NOW = '2026-12-28T12:00:00.000Z';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function iso(dayKey: string, time = '12:00:00'): string {
  return `${dayKey}T${time}.000Z`;
}

const CONFIDENCE = {
  score: 0.85,
  dims: { sourceLevel: 0.8, examCorroboration: 0.9, timeliness: 1, crossSource: 0.7 },
  level: 'verified' as const,
  computedAt: '2026-12-01T00:00:00.000Z',
};

const SOURCE: ContentSourceRef[] = [{ sourceId: 'src.comprehensive.syllabus', locator: '综合素质 考纲' }];

/* ---------------- KP 内容（示例数据，非教学内容） ---------------- */

function kp(partial: {
  id: string;
  subject: KnowledgePointDTO['subject'];
  title: string;
  chapterId: string;
  order: number;
  summary: string;
  blocks: ContentBlock[];
  examWeight: number;
  tags: string[];
  parentId?: string | null;
  status?: KnowledgePointDTO['status'];
  sources?: ContentSourceRef[];
}): KnowledgePointDTO {
  return {
    id: partial.id,
    subject: partial.subject,
    title: partial.title,
    chapterId: partial.chapterId,
    parentId: partial.parentId ?? null,
    order: partial.order,
    summary: partial.summary,
    blocks: partial.blocks,
    examWeight: partial.examWeight,
    tags: partial.tags,
    sources: partial.sources ?? SOURCE,
    confidence: CONFIDENCE,
    status: partial.status ?? 'published',
    updatedAt: '2026-12-01T00:00:00.000Z',
    aliases: [],
    sectionId: null,
    examVariants: [],
    examples: [],
    relations: [],
    quotes: [],
  };
}

const COMPREHENSIVE_KPS: KnowledgePointDTO[] = [
  kp({
    id: 'kp.comprehensive.foundation.definition',
    subject: 'comprehensive',
    title: '会计信息使用者的决策需求',
    chapterId: 'ch.comprehensive.foundation',
    order: 1,
    summary: '理解投资者、债权人、监管者等使用者如何依赖会计信息做出决策。',
    blocks: [
      { kind: 'text', text: '会计信息的使用者分为内部使用者与外部使用者两类。' },
      {
        kind: 'case',
        title: '真实情境：小微企业的报表读者',
        text: '银行信贷经理在审批贷款时，重点关注企业的偿债能力与现金流。',
        anchor: '案例 1-1',
      },
    ],
    examWeight: 0.55,
    tags: ['基础', '信息使用者'],
  }),
  kp({
    id: 'kp.comprehensive.foundation.ethics-basics',
    subject: 'comprehensive',
    title: '职业道德基本原则',
    chapterId: 'ch.comprehensive.foundation',
    order: 2,
    summary: '诚信、客观公正、专业胜任能力与应有的关注、保密、良好职业行为。',
    blocks: [
      { kind: 'text', text: '职业道德基本原则是注册会计师执业行为的底线要求。' },
      { kind: 'callout', tone: 'trap', text: '保密原则并非绝对，法律法规要求披露的情形除外。' },
      {
        kind: 'case',
        title: '真实情境：客户施压与独立性',
        text: '客户以续约施压要求调整审计意见，注册会计师应当拒绝并记录。',
        anchor: '案例 1-2',
      },
    ],
    examWeight: 0.75,
    tags: ['职业道德', '诚信'],
  }),
  kp({
    id: 'kp.comprehensive.foundation.regulation-frame',
    subject: 'comprehensive',
    title: '财经法规框架',
    chapterId: 'ch.comprehensive.foundation',
    order: 3,
    summary: '会计法、注册会计师法及相关行政法规构成的多层次法规体系。',
    blocks: [{ kind: 'text', text: '财经法规体系由法律、行政法规、部门规章与规范性文件构成。' }],
    examWeight: 0.6,
    tags: ['法规'],
  }),
  kp({
    id: 'kp.comprehensive.thinking.logic',
    subject: 'comprehensive',
    title: '逻辑推理与论证结构',
    chapterId: 'ch.comprehensive.thinking',
    order: 1,
    summary: '识别前提与结论，判断论证是否有效，是综合分析题的基础。',
    blocks: [
      { kind: 'text', text: '论证由前提、推理过程与结论三部分组成。' },
      {
        kind: 'case',
        title: '真实情境：审计证据的充分性判断',
        text: '仅凭管理层声明不足以形成结论，需要与函证、盘点等证据相互印证。',
        anchor: '案例 2-1',
      },
    ],
    examWeight: 0.7,
    tags: ['逻辑', '推理'],
  }),
  kp({
    id: 'kp.comprehensive.thinking.quant',
    subject: 'comprehensive',
    title: '数据解读与估算',
    chapterId: 'ch.comprehensive.thinking',
    order: 2,
    summary: '快速读取表格与比率，在信息不完全时做出合理估算。',
    blocks: [{ kind: 'text', text: '常用比率包括增长率、占比与周转率，估算时注意量纲一致。' }],
    examWeight: 0.65,
    tags: ['数据'],
  }),
  kp({
    id: 'kp.comprehensive.thinking.writing',
    subject: 'comprehensive',
    title: '书面表达与分析',
    chapterId: 'ch.comprehensive.thinking',
    order: 3,
    summary: '用结构化的书面表达呈现分析过程、结论与建议。',
    blocks: [
      { kind: 'text', text: '书面表达应结论先行，论据分层，避免空泛表述。' },
      {
        kind: 'case',
        title: '真实情境：管理层建议书',
        text: '针对成本异常波动，建议书需给出数据依据、原因假设与可执行建议。',
      },
    ],
    examWeight: 0.6,
    tags: ['表达'],
  }),
  kp({
    id: 'kp.comprehensive.career.communication',
    subject: 'comprehensive',
    title: '沟通与协作',
    chapterId: 'ch.comprehensive.career',
    order: 1,
    summary: '与客户、管理层及团队成员有效沟通，推动问题解决。',
    blocks: [
      { kind: 'text', text: '沟通前明确目标、对象与关键信息，沟通后形成书面记录。' },
      {
        kind: 'case',
        title: '真实情境：跨部门对账分歧',
        text: '与业务部门核对收入确认口径时，先对齐口径再核对数据。',
        anchor: '案例 3-1',
      },
    ],
    examWeight: 0.5,
    tags: ['沟通'],
  }),
  kp({
    id: 'kp.comprehensive.career.learning',
    subject: 'comprehensive',
    title: '持续学习与职业道德判断',
    chapterId: 'ch.comprehensive.career',
    order: 2,
    summary: '在准则与法规持续更新中保持胜任能力，并作出职业道德判断。',
    blocks: [{ kind: 'text', text: '持续学习是保持专业胜任能力的必要途径。' }],
    examWeight: 0.5,
    tags: ['职业道德', '学习'],
    parentId: 'kp.comprehensive.foundation.ethics-basics',
  }),
];

const OTHER_KPS: KnowledgePointDTO[] = [
  FIXTURE_KP,
  kp({
    id: 'kp.tax.vat-scope',
    subject: 'tax',
    title: '增值税征税范围',
    chapterId: 'ch.tax.vat',
    order: 1,
    summary: '增值税征税范围包括销售货物、劳务、服务、无形资产和不动产。',
    blocks: [{ kind: 'text', text: '判断是否属于增值税征税范围，先看是否发生应税交易。' }],
    examWeight: 0.8,
    tags: ['增值税'],
    sources: [{ sourceId: 'src.tax.vat', locator: '税法 第二章 增值税' }],
  }),
  kp({
    id: 'kp.law.contract-validity',
    subject: 'law',
    title: '合同效力认定',
    chapterId: 'ch.law.contract',
    order: 1,
    summary: '合同效力需从主体、意思表示与内容合法性三方面判断。',
    blocks: [{ kind: 'text', text: '无效、可撤销与效力待定是三类常见效力瑕疵。' }],
    examWeight: 0.7,
    tags: ['合同'],
    sources: [{ sourceId: 'src.law.contract', locator: '经济法 第二章 合同' }],
  }),
  kp({
    id: 'kp.strategy-risk.swot',
    subject: 'strategy-risk',
    title: 'SWOT 分析',
    chapterId: 'ch.strategy-risk.swot',
    order: 1,
    summary: '从优势、劣势、机会、威胁四个维度分析企业内外部环境。',
    blocks: [{ kind: 'text', text: 'SWOT 分析需与战略选择相匹配。' }],
    examWeight: 0.6,
    tags: ['战略分析'],
    sources: [{ sourceId: 'src.strategy.swot', locator: '战略与风控 第一章' }],
  }),
];

/* ---------------- 题目 ---------------- */

function question(partial: {
  id: string;
  subject: QuestionDTO['subject'];
  kpIds: string[];
  stem: string;
  status?: QuestionDTO['status'];
  score?: number;
}): QuestionDTO {
  return {
    id: partial.id,
    subject: partial.subject,
    kpIds: partial.kpIds,
    type: 'single',
    stem: partial.stem,
    options: [
      { key: 'A', text: '选项 A' },
      { key: 'B', text: '选项 B' },
      { key: 'C', text: '选项 C' },
      { key: 'D', text: '选项 D' },
    ],
    answer: ['A'],
    explanation: '示例解析：非教学内容。',
    difficulty: 3,
    expectedSeconds: 45,
    examWeight: 0.7,
    examRefs: [],
    sources: [{ sourceId: 'src.comprehensive.syllabus', locator: '示例' }],
    confidence: { ...CONFIDENCE, score: partial.score ?? 0.85 },
    status: partial.status ?? 'published',
    tags: ['示例'],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

const MOCK_QUESTIONS: QuestionDTO[] = [
  FIXTURE_QUESTION,
  question({
    id: 'q.accounting.202612.0002',
    subject: 'accounting',
    kpIds: ['kp.accounting.inventory-measurement'],
    stem: '下列关于存货可变现净值的表述中，正确的是（ ）。',
  }),
  question({
    id: 'q.tax.202612.0001',
    subject: 'tax',
    kpIds: ['kp.tax.vat-scope'],
    stem: '下列各项中，属于增值税征税范围的是（ ）。',
  }),
  question({
    id: 'q.tax.202612.0002',
    subject: 'tax',
    kpIds: ['kp.tax.vat-scope'],
    stem: '下列行为中，应视同销售缴纳增值税的是（ ）。',
  }),
  question({
    id: 'q.law.202612.0001',
    subject: 'law',
    kpIds: ['kp.law.contract-validity'],
    stem: '下列合同中，属于无效合同的是（ ）。',
  }),
  question({
    id: 'q.strategy-risk.202612.0001',
    subject: 'strategy-risk',
    kpIds: ['kp.strategy-risk.swot'],
    stem: 'SWOT 分析中的“机会”属于（ ）。',
  }),
  question({
    id: 'q.strategy-risk.202612.0002',
    subject: 'strategy-risk',
    kpIds: ['kp.strategy-risk.swot'],
    stem: '下列各项中，属于企业外部环境分析内容的是（ ）。',
  }),
  // review 状态、score < 0.65：不计入 eligible
  question({
    id: 'q.comprehensive.202612.0001',
    subject: 'comprehensive',
    kpIds: ['kp.comprehensive.thinking.logic'],
    stem: '下列关于论证结构的表述中，正确的是（ ）。',
    status: 'review',
    score: 0.6,
  }),
];

/* ---------------- 内容快照 ---------------- */

export function createMockSnapshot(): ContentSnapshot {
  const kps: Record<string, KnowledgePointDTO> = {};
  for (const item of [...COMPREHENSIVE_KPS, ...OTHER_KPS]) kps[item.id] = item;
  const questions: Record<string, QuestionDTO> = {};
  for (const item of MOCK_QUESTIONS) questions[item.id] = item;

  return {
    manifest: {
      schemaVersion: 1,
      revision: `sha256:${'m'.repeat(64)}`,
      builtAt: '2026-12-01T00:00:00.000Z',
      counts: {
        subjects: FIXTURE_SUBJECTS.length,
        kps: Object.keys(kps).length,
        questions: Object.keys(questions).length,
      },
      files: [],
    },
    subjects: FIXTURE_SUBJECTS,
    indexes: {
      comprehensive: {
        subjectId: 'comprehensive',
        chapters: [
          {
            id: 'ch.comprehensive.foundation',
            title: '基础认知',
            order: 1,
            kpIds: [
              'kp.comprehensive.foundation.definition',
              'kp.comprehensive.foundation.ethics-basics',
              'kp.comprehensive.foundation.regulation-frame',
            ],
          },
          {
            id: 'ch.comprehensive.thinking',
            title: '思维方法',
            order: 2,
            kpIds: [
              'kp.comprehensive.thinking.logic',
              'kp.comprehensive.thinking.quant',
              'kp.comprehensive.thinking.writing',
            ],
          },
          {
            id: 'ch.comprehensive.career',
            title: '职业素养',
            order: 3,
            kpIds: [
              'kp.comprehensive.career.communication',
              'kp.comprehensive.career.learning',
            ],
          },
        ],
      },
    },
    kps,
    questions,
    synonyms: { version: 1, map: {} },
  };
}

/** 一个空的但「已到齐」的内容状态，用于 3D 在无内容时的空态与测试。 */
export function createEmptySnapshot(): ContentSnapshot {
  return {
    manifest: {
      schemaVersion: 1,
      revision: `sha256:${'0'.repeat(64)}`,
      builtAt: '2026-12-01T00:00:00.000Z',
      counts: { subjects: 0, kps: 0, questions: 0 },
      files: [],
    },
    subjects: [],
    indexes: {},
    kps: {},
    questions: {},
    synonyms: { version: 1, map: {} },
  };
}

export function createMockContentState(snapshot: ContentSnapshot = createMockSnapshot()): ContentState {
  return {
    status: 'ready',
    snapshot,
    error: null,
    isStale: false,
    refresh: () => undefined,
  };
}

export const mockContentState: ContentStateLike = createMockContentState();

/* ---------------- API 种子数据 ---------------- */

export interface MockSeed {
  pins: PinsResponse;
  statsQuestions: QuestionStatsResponse;
  statsWeek: StatsWeek;
  todayQueue: TodayDTO;
  statsToday: StatsToday;
  mistakes: MistakesResponse;
}

function cardState(partial: Partial<CardStateDTO>): CardStateDTO {
  return { ...FIXTURE_CARD_STATE, ...partial };
}

function buildWeekDays(): StatsWeekDay[] {
  const rows: Array<[string, number, number, number, number]> = [
    // [dayKey, answered, correct, activeMinutes, questionMinutes]
    ['2026-12-22', 18, 14, 108, 72],
    ['2026-12-23', 0, 0, 0, 0],
    ['2026-12-24', 25, 19, 144, 96],
    ['2026-12-25', 30, 24, 168, 120],
    ['2026-12-26', 12, 9, 72, 48],
    ['2026-12-27', 24, 20, 132, 90],
    ['2026-12-28', 42, 33, 216, 144],
  ];
  return rows.map(([dayKey, answered, correct, activeMinutes, questionMinutes]) => ({
    dayKey,
    answered,
    correct,
    activeMs: activeMinutes * 60_000,
    questionMs: questionMinutes * 60_000,
  }));
}

export function createEmptySeed(): MockSeed {
  const days = buildWeekDays().map((day) => ({
    dayKey: day.dayKey,
    answered: 0,
    correct: 0,
    activeMs: 0,
    questionMs: 0,
  }));
  return {
    pins: [],
    statsQuestions: [],
    statsWeek: {
      fromDayKey: days[0].dayKey,
      toDayKey: days[days.length - 1].dayKey,
      days,
      totals: { activeMs: 0, questionMs: 0, answered: 0, correct: 0 },
    },
    todayQueue: {
      dayKey: DAY_KEY,
      cap: 150,
      answeredToday: 0,
      pendingCount: 0,
      serverNow: SERVER_NOW,
      items: [],
    },
    statsToday: {
      dayKey: DAY_KEY,
      activeMs: 0,
      questionMs: 0,
      answered: 0,
      correct: 0,
      cap: 150,
      streakDays: 0,
    },
    mistakes: [],
  };
}

export function createDemoSeed(): MockSeed {
  const days = buildWeekDays();
  const totals = days.reduce(
    (acc, day) => ({
      activeMs: acc.activeMs + day.activeMs,
      questionMs: acc.questionMs + day.questionMs,
      answered: acc.answered + day.answered,
      correct: acc.correct + day.correct,
    }),
    { activeMs: 0, questionMs: 0, answered: 0, correct: 0 },
  );

  const items: QueueItemDTO[] = [
    {
      queueItemId: 'mock-qi-1',
      questionId: 'q.accounting.202612.0001',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'done',
      state: cardState({
        state: 2,
        stability: 9.5,
        difficulty: 5.2,
        reps: 4,
        lapses: 1,
        nextDueAt: iso('2027-01-06'),
        lastReviewAt: iso('2026-12-28'),
        elapsedDays: 2,
        scheduledDays: 9,
        lastRating: 3,
      }),
    },
    {
      queueItemId: 'mock-qi-2',
      questionId: 'q.accounting.202612.0002',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'done',
      state: cardState({
        state: 1,
        stability: 1.8,
        difficulty: 5.8,
        reps: 1,
        lapses: 0,
        nextDueAt: iso('2026-12-30'),
        lastReviewAt: iso('2026-12-28'),
        elapsedDays: 0,
        scheduledDays: 2,
        lastRating: 2,
      }),
    },
    {
      queueItemId: 'mock-qi-3',
      questionId: 'q.tax.202612.0001',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'done',
      state: cardState({
        state: 2,
        stability: 8.2,
        difficulty: 5.0,
        reps: 5,
        lapses: 0,
        nextDueAt: iso('2027-01-05'),
        lastReviewAt: iso('2026-12-28'),
        elapsedDays: 1,
        scheduledDays: 8,
        lastRating: 3,
      }),
    },
    {
      queueItemId: 'mock-qi-4',
      questionId: 'q.law.202612.0001',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'done',
      state: cardState({
        state: 1,
        stability: 2.2,
        difficulty: 6.1,
        reps: 1,
        lapses: 0,
        nextDueAt: iso('2026-12-31'),
        lastReviewAt: iso('2026-12-28'),
        elapsedDays: 0,
        scheduledDays: 3,
        lastRating: 2,
      }),
    },
    {
      queueItemId: 'mock-qi-5',
      questionId: 'q.strategy-risk.202612.0001',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'done',
      state: cardState({
        state: 2,
        stability: 3.5,
        difficulty: 5.5,
        reps: 3,
        lapses: 0,
        nextDueAt: iso('2026-12-31'),
        lastReviewAt: iso('2026-12-28'),
        elapsedDays: 1,
        scheduledDays: 4,
        lastRating: 3,
      }),
    },
    {
      queueItemId: 'mock-qi-6',
      questionId: 'q.strategy-risk.202612.0002',
      origin: 'review',
      dayKey: DAY_KEY,
      status: 'pending',
      state: null,
    },
    {
      queueItemId: 'mock-qi-7',
      questionId: 'q.tax.202612.0002',
      origin: 'new',
      dayKey: DAY_KEY,
      status: 'pending',
      state: null,
    },
  ];

  return {
    pins: [
      {
        id: 'mock-pin-1',
        targetType: 'kp',
        targetId: 'kp.comprehensive.foundation.ethics-basics',
        createdAt: iso('2026-12-20'),
      },
      {
        id: 'mock-pin-2',
        targetType: 'kp',
        targetId: 'kp.comprehensive.thinking.logic',
        createdAt: iso('2026-12-24'),
      },
      {
        id: 'mock-pin-3',
        targetType: 'question',
        targetId: 'q.accounting.202612.0001',
        createdAt: iso('2026-12-26'),
      },
    ],
    statsQuestions: [
      {
        questionId: 'q.accounting.202612.0001',
        attempts: 12,
        wrong: 3,
        errorRate: 0.25,
        lastWrongAt: iso('2026-12-26'),
      },
      {
        questionId: 'q.accounting.202612.0002',
        attempts: 5,
        wrong: 2,
        errorRate: 0.4,
        lastWrongAt: iso('2026-12-27'),
      },
      {
        questionId: 'q.tax.202612.0001',
        attempts: 8,
        wrong: 4,
        errorRate: 0.5,
        lastWrongAt: iso('2026-12-27'),
      },
      {
        questionId: 'q.law.202612.0001',
        attempts: 6,
        wrong: 1,
        errorRate: 1 / 6,
        lastWrongAt: iso('2026-12-24'),
      },
      {
        questionId: 'q.strategy-risk.202612.0001',
        attempts: 4,
        wrong: 0,
        errorRate: 0,
        lastWrongAt: null,
      },
      {
        questionId: 'q.strategy-risk.202612.0002',
        attempts: 3,
        wrong: 2,
        errorRate: 2 / 3,
        lastWrongAt: iso('2026-12-28'),
      },
    ],
    statsWeek: {
      fromDayKey: days[0].dayKey,
      toDayKey: days[days.length - 1].dayKey,
      days,
      totals,
    },
    todayQueue: {
      dayKey: DAY_KEY,
      cap: 150,
      answeredToday: 42,
      pendingCount: 2,
      serverNow: SERVER_NOW,
      items,
    },
    statsToday: {
      dayKey: DAY_KEY,
      activeMs: 216 * 60_000,
      questionMs: 144 * 60_000,
      answered: 42,
      correct: 33,
      cap: 150,
      streakDays: 5,
    },
    mistakes: [
      { questionId: 'q.law.202612.0001', wrongCount: 4, lastWrongAt: iso('2026-12-24') },
      { questionId: 'q.tax.202612.0001', wrongCount: 3, lastWrongAt: iso('2026-12-27') },
      { questionId: 'q.accounting.202612.0002', wrongCount: 2, lastWrongAt: iso('2026-12-27') },
    ],
  };
}

/* ---------------- Mock API（与 api 同接口） ---------------- */

/**
 * 结构同 lib/api.ts 的 api 对象：所有方法均返回 Promise，数据来自 seed（默认 demo）。
 * 用于 ?mock=1 演示与组件测试；不发送任何网络请求。
 */
export function createMockApi(seed: MockSeed = createDemoSeed()): ApiClient {
  let pins: Pin[] = seed.pins.map((pin) => ({ ...pin }));
  let notes: FeynmanNote[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const mockApi: ApiClient = {
    register: async (_input: RegisterRequest): Promise<AuthResponse> => ({ user: FIXTURE_USER }),
    login: async (_input): Promise<AuthResponse> => ({ user: FIXTURE_USER }),
    logout: async (): Promise<void> => undefined,
    getMe: async (): Promise<MeResponse> => ({ user: FIXTURE_USER, settings: { ...FIXTURE_SETTINGS } }),

    startStudySession: async (): Promise<StudySessionStartResponse> => ({
      sessionId: 'mock-session',
      startedAt: seed.todayQueue.serverNow,
      dayKey: seed.todayQueue.dayKey,
    }),
    heartbeat: async (_input: HeartbeatRequest): Promise<HeartbeatResponse> => ({
      ok: true,
      serverNow: seed.todayQueue.serverNow,
      dayKey: seed.todayQueue.dayKey,
    }),
    endStudySession: async (_input: StudySessionEndRequest): Promise<OkResponse> => ({ ok: true }),

    getTodayQueue: async (): Promise<TodayDTO> => clone(seed.todayQueue),
    addToQueue: async (input: QueueAddRequest): Promise<QueueAddResponse> => ({
      item: {
        queueItemId: nextId('mock-qi'),
        questionId: input.questionId,
        origin: input.origin,
        dayKey: seed.todayQueue.dayKey,
        status: 'pending',
        state: null,
      },
    }),
    skipQueueItem: async (_input: QueueSkipRequest): Promise<OkResponse> => ({ ok: true }),
    serveQueueItem: async (_input: QueueServeRequest): Promise<OkResponse> => ({ ok: true }),

    submitReview: async (_input: ReviewRequest): Promise<ReviewResponse> => ({
      ok: true,
      replayed: false,
      state: { ...FIXTURE_CARD_STATE },
      nextDueAt: seed.todayQueue.serverNow,
      today: {
        dayKey: seed.todayQueue.dayKey,
        answered: seed.statsToday.answered,
        cap: seed.statsToday.cap,
      },
    }),

    getStatsToday: async (): Promise<StatsToday> => ({ ...seed.statsToday }),
    getStatsWeek: async (): Promise<StatsWeek> => clone(seed.statsWeek),
    getStatsQuestions: async (_limit = 100): Promise<QuestionStatsResponse> => clone(seed.statsQuestions),
    getMistakes: async (_limit = 30): Promise<MistakesResponse> => clone(seed.mistakes),
    getRecentSearches: async (_limit = 10): Promise<RecentSearchesResponse> => [],
    logSearch: async (_query: string): Promise<OkResponse> => ({ ok: true }),

    getSettings: async (): Promise<SettingsDTO> => ({ ...FIXTURE_SETTINGS }),
    patchSettings: async (settings) => ({ ...FIXTURE_SETTINGS, ...settings }),

    getPins: async (): Promise<PinsResponse> => pins.map((pin) => ({ ...pin })),
    createPin: async (input: PinCreateRequest): Promise<PinCreateResponse> => {
      const pin: Pin = {
        id: nextId('mock-pin'),
        targetType: input.targetType,
        targetId: input.targetId,
        createdAt: seed.todayQueue.serverNow,
      };
      pins = [...pins, pin];
      return { pin };
    },
    deletePin: async (id: string): Promise<void> => {
      pins = pins.filter((pin) => pin.id !== id);
    },

    /* v2：复盘 / 费曼（最小 mock，仅为类型对齐；综合素养页不使用这些方法） */
    getInsightsOverview: async (_days = 30): Promise<InsightsOverviewResponse> => ({
      dayKey: seed.todayQueue.dayKey,
      streakDays: seed.statsToday.streakDays,
      learnedKpCount: 0,
      reviewedToday: seed.statsToday.answered,
      daily: [],
      recent: [],
      dueForecast: [],
    }),
    getForgetting: async (_days = 30, _limit = 30): Promise<InsightsForgettingResponse> => ({
      dayKey: seed.todayQueue.dayKey,
      items: [],
    }),
    markForget: async (input: ForgetMarkRequest): Promise<ForgetMarkResponse> => ({
      kpId: input.kpId,
      stability: 1,
      retrievability: input.kind === 'forgot' ? 0.2 : 0.5,
      nextDueAt: null,
      eventId: nextId('mock-forget'),
      adjustedQuestions: 0,
    }),
    undoForget: async (_eventId: string): Promise<ForgetRevertResponse> => ({ ok: true }),

    reviewFeynman: async (_input: FeynmanReviewRequest): Promise<FeynmanReviewResponse> => ({
      score: 60,
      verdict: 'partial',
      strengths: ['（mock）已提交复述'],
      gaps: [],
      suggestions: ['（mock）接入真实评审模型后返回评分'],
      model: 'mock',
    }),
    getFeynmanNotes: async (kpId?: string, limit = 20): Promise<FeynmanNotesResponse> => ({
      items: notes
        .filter((note) => (kpId ? note.kpId === kpId : true))
        .slice(0, limit)
        .map((note) => ({ ...note })),
    }),
    saveFeynmanNote: async (input: FeynmanNoteCreateRequest): Promise<FeynmanNoteCreateResponse> => {
      const note: FeynmanNote = {
        id: nextId('mock-feynman-note'),
        kpId: input.kpId,
        text: input.text,
        score: input.score ?? null,
        review: input.review ?? null,
        createdAt: seed.todayQueue.serverNow,
      };
      notes = [...notes, note];
      return { id: note.id };
    },

    health: async (): Promise<HealthResponse> => ({ ok: true, time: seed.todayQueue.serverNow }),
  };

  return mockApi;
}

/** 默认 demo mock API（页面 ?mock=1 使用）。 */
export const mockApi: ApiClient = createMockApi();
