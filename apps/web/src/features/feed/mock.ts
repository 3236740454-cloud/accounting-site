/**
 * Feed 的 mock 数据 + 内存 API 适配（与 lib/api.ts 的 ApiClient 同接口）。
 * 启用方式：URL `?mock=1` 或环境变量 `VITE_FEED_MOCK=1`（默认真实 api）。
 * 仅用于无 API 时开发/演示与组件测试，非教学内容（示例数据）。
 */
import type {
  AuthResponse,
  CardStateDTO,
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
  InsightsForgettingResponse,
  InsightsOverviewResponse,
  KnowledgePointDTO,
  MeResponse,
  Pin,
  PinCreateRequest,
  PinCreateResponse,
  PinTargetType,
  PinsResponse,
  QuestionDTO,
  QuestionType,
  QueueAddRequest,
  QueueAddResponse,
  QueueItemDTO,
  QueueOrigin,
  QueueServeRequest,
  QueueSkipRequest,
  RecentSearchesResponse,
  RegisterRequest,
  ReviewRequest,
  ReviewResponse,
  SettingsDTO,
  StatsToday,
  StatsWeek,
  StudySessionEndRequest,
  StudySessionStartResponse,
  TodayDTO,
  UserDTO,
} from '@accounting/contracts';
import { FIXTURE_SETTINGS, FIXTURE_SUBJECTS, FIXTURE_USER } from '@accounting/contracts';
import { ApiClientError } from '../../lib/api';
import { isoNow, nowMs } from '../../lib/clock';
import type { ContentSnapshot, ContentState } from '../../lib/content';
import type { ApiClient } from '../../lib/api';

/* ------------------------------------------------------------------ */
/* 内容快照：16 题 + 4 个知识点（single / multiple / judge 混合）        */
/* ------------------------------------------------------------------ */

const MOCK_DAY_KEY = '2026-12-28';
const MOCK_CAP = 150;

const CONF = {
  score: 0.888,
  dims: { sourceLevel: 0.85, examCorroboration: 1, timeliness: 1, crossSource: 0.7 },
  level: 'verified' as const,
  computedAt: '2026-12-01T00:00:00.000Z',
};

const SRC_ACC: ContentSourceRef = { sourceId: 'src.mock-accounting', locator: '第三章 存货 第一节' };
const SRC_TAX: ContentSourceRef = { sourceId: 'src.mock-tax', locator: '第二章 增值税 第三节' };
const SRC_LAW: ContentSourceRef = { sourceId: 'src.mock-law', locator: '第一章 代理制度 第二节' };

function mockKp(
  id: string,
  subject: KnowledgePointDTO['subject'],
  title: string,
  chapterId: string,
  source: ContentSourceRef,
): KnowledgePointDTO {
  return {
    id,
    subject,
    title,
    chapterId,
    parentId: null,
    order: 1,
    summary: `${title}（mock 示例知识点）。`,
    blocks: [{ kind: 'text', text: `${title}：mock 示例内容。` }],
    examWeight: 0.7,
    tags: ['mock'],
    sources: [source],
    confidence: CONF,
    status: 'published',
    updatedAt: '2026-12-01T00:00:00.000Z',
    aliases: [],
    sectionId: null,
    examVariants: [],
    examples: [],
    relations: [],
    quotes: [],
  };
}

const KP_ACCOUNTING_INV = mockKp(
  'kp.mock.accounting.inventory',
  'accounting',
  '存货的初始计量',
  'ch.mock.accounting.inventory',
  SRC_ACC,
);
const KP_ACCOUNTING_FA = mockKp(
  'kp.mock.accounting.fixed-assets',
  'accounting',
  '固定资产的初始计量',
  'ch.mock.accounting.fixed-assets',
  SRC_ACC,
);
const KP_TAX_VAT = mockKp('kp.mock.tax.vat-input', 'tax', '增值税进项税额', 'ch.mock.tax.vat', SRC_TAX);
const KP_LAW_AGENCY = mockKp('kp.mock.law.agency', 'law', '代理制度', 'ch.mock.law.agency', SRC_LAW);

interface QuestionSeed {
  id: string;
  subject: QuestionDTO['subject'];
  kpIds: string[];
  type: QuestionType;
  stem: string;
  options: { key: string; text: string }[];
  answer: string[];
  explanation: string;
  expectedSeconds?: number;
  sources: ContentSourceRef[];
}

const JUDGE_OPTIONS = [
  { key: 'T', text: '正确' },
  { key: 'F', text: '错误' },
];

function abcd(a: string, b: string, c: string, d: string) {
  return [
    { key: 'A', text: a },
    { key: 'B', text: b },
    { key: 'C', text: c },
    { key: 'D', text: d },
  ];
}

const QUESTION_SEEDS: QuestionSeed[] = [
  {
    id: 'q.mock.0001',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_INV.id],
    type: 'single',
    stem: '下列各项中，不应计入外购存货成本的是（ ）。',
    options: abcd('购买价款', '入库前的挑选整理费', '运输途中的非正常损耗', '运输途中的合理损耗'),
    answer: ['C'],
    explanation: '运输途中的非正常损耗属于非正常消耗，计入当期损益，不计入存货采购成本。',
    expectedSeconds: 45,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0002',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_INV.id],
    type: 'judge',
    stem: '外购存货运输途中的合理损耗应计入存货采购成本。',
    options: JUDGE_OPTIONS,
    answer: ['T'],
    explanation: '合理损耗构成采购成本的一部分，不从采购成本中扣除。',
    expectedSeconds: 20,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0003',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_FA.id],
    type: 'multiple',
    stem: '下列各项中，应计入外购固定资产成本的有（ ）。',
    options: abcd('购买价款', '运输费', '安装调试费', '员工培训费'),
    answer: ['A', 'B', 'C'],
    explanation: '员工培训费不计入固定资产成本，应于发生时计入当期损益。',
    expectedSeconds: 50,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0004',
    subject: 'tax',
    kpIds: [KP_TAX_VAT.id],
    type: 'single',
    stem: '下列情形中，一般纳税人购进货物的进项税额不得从销项税额中抵扣的是（ ）。',
    options: abcd('用于生产应税产品', '用于集体福利', '用于对外投资', '用于销售应税产品'),
    answer: ['B'],
    explanation: '用于集体福利或个人消费的购进货物，其进项税额不得抵扣。',
    expectedSeconds: 40,
    sources: [SRC_TAX],
  },
  {
    id: 'q.mock.0005',
    subject: 'tax',
    kpIds: [KP_TAX_VAT.id],
    type: 'judge',
    stem: '小规模纳税人购进货物支付的增值税不得抵扣，应计入货物成本。',
    options: JUDGE_OPTIONS,
    answer: ['T'],
    explanation: '小规模纳税人采用简易计税，进项税额不得抵扣，计入采购成本。',
    expectedSeconds: 20,
    sources: [SRC_TAX],
  },
  {
    id: 'q.mock.0006',
    subject: 'law',
    kpIds: [KP_LAW_AGENCY.id],
    type: 'multiple',
    stem: '下列各项中，属于代理行为特征的有（ ）。',
    options: abcd('以被代理人的名义实施', '在授权范围内独立为意思表示', '法律后果由被代理人承担', '代理人以自己名义为意思表示且不披露被代理人'),
    answer: ['A', 'B', 'C'],
    explanation: '代理要求以被代理人名义、在授权范围内实施，后果归属被代理人；D 属行纪/间接代理情形。',
    expectedSeconds: 50,
    sources: [SRC_LAW],
  },
  {
    id: 'q.mock.0007',
    subject: 'law',
    kpIds: [KP_LAW_AGENCY.id],
    type: 'single',
    stem: '无权代理中，相对人有理由相信行为人有代理权的，该代理行为（ ）。',
    options: abcd('当然无效', '效力待定', '有效（表见代理）', '可撤销'),
    answer: ['C'],
    explanation: '构成表见代理的，代理行为有效，由被代理人承担法律后果。',
    expectedSeconds: 35,
    sources: [SRC_LAW],
  },
  {
    id: 'q.mock.0008',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_FA.id],
    type: 'single',
    stem: '企业外购一台需要安装的生产设备，其入账价值为（ ）。',
    options: abcd('仅购买价款', '购买价款加运杂费', '购买价款、运杂费、安装调试费等达到预定可使用状态前的必要支出', '购买价款加员工培训费'),
    answer: ['C'],
    explanation: '外购固定资产成本包括购买价款、相关税费及达到预定可使用状态前的运输、安装、调试等必要支出。',
    expectedSeconds: 40,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0009',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_FA.id],
    type: 'judge',
    stem: '固定资产的日常修理费用应当计入固定资产成本。',
    options: JUDGE_OPTIONS,
    answer: ['F'],
    explanation: '日常修理费用应于发生时计入当期损益，不符合资本化条件。',
    expectedSeconds: 20,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0010',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_INV.id],
    type: 'multiple',
    stem: '下列各项中，应计入存货成本的有（ ）。',
    options: abcd('购买价款', '入库前的挑选整理费', '运输途中的合理损耗', '运输途中的非正常损耗'),
    answer: ['A', 'B', 'C'],
    explanation: '非正常损耗计入当期损益，其余三项构成外购存货采购成本。',
    expectedSeconds: 50,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0011',
    subject: 'tax',
    kpIds: [KP_TAX_VAT.id],
    type: 'single',
    stem: '一般纳税人购进用于下列项目的货物，其进项税额准予抵扣的是（ ）。',
    options: abcd('简易计税项目', '免税项目', '集体福利', '生产应税产品'),
    answer: ['D'],
    explanation: '用于简易计税、免税、集体福利的购进货物，进项税额不得抵扣；用于生产应税产品的可以抵扣。',
    expectedSeconds: 40,
    sources: [SRC_TAX],
  },
  {
    id: 'q.mock.0012',
    subject: 'law',
    kpIds: [KP_LAW_AGENCY.id],
    type: 'judge',
    stem: '代理人在代理权限内，可以以被代理人的名义独立为意思表示。',
    options: JUDGE_OPTIONS,
    answer: ['T'],
    explanation: '代理人在授权范围内独立为意思表示，并以被代理人名义实施。',
    expectedSeconds: 25,
    sources: [SRC_LAW],
  },
  {
    id: 'q.mock.0013',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_INV.id],
    type: 'single',
    stem: '投资者投入的存货，其入账成本应当按（ ）确定。',
    options: abcd('历史成本', '投资合同约定的价值（不公允的除外）', '可变现净值', '公允价值变动'),
    answer: ['B'],
    explanation: '投资者投入存货的成本，按投资合同或协议约定价值确定，但约定价值不公允的除外。',
    expectedSeconds: 35,
    sources: [SRC_ACC],
  },
  {
    id: 'q.mock.0014',
    subject: 'tax',
    kpIds: [KP_TAX_VAT.id],
    type: 'multiple',
    stem: '下列各项中，属于增值税一般纳税人进项税额不得抵扣情形的有（ ）。',
    options: abcd('用于简易计税方法计税项目的购进货物', '用于集体福利的购进货物', '非正常损失的购进货物', '用于生产应税产品的购进原材料'),
    answer: ['A', 'B', 'C'],
    explanation: '用于简易计税、免税、集体福利、个人消费及非正常损失的购进货物，进项税额不得抵扣。',
    expectedSeconds: 55,
    sources: [SRC_TAX],
  },
  {
    id: 'q.mock.0015',
    subject: 'law',
    kpIds: [KP_LAW_AGENCY.id],
    type: 'single',
    stem: '代理关系终止后，代理人继续实施代理行为的，该行为（ ）。',
    options: abcd('当然有效', '当然无效，绝不产生任何后果', '一般无效，但构成表见代理的除外', '一律可撤销'),
    answer: ['C'],
    explanation: '代理关系终止后的代理行为一般无效，但相对人有理由相信其有代理权的，构成表见代理而有效。',
    expectedSeconds: 40,
    sources: [SRC_LAW],
  },
  {
    id: 'q.mock.0016',
    subject: 'accounting',
    kpIds: [KP_ACCOUNTING_FA.id],
    type: 'judge',
    stem: '外购固定资产的增值税进项税额（可抵扣的）不计入固定资产成本。',
    options: JUDGE_OPTIONS,
    answer: ['T'],
    explanation: '可抵扣的增值税进项税额单独确认为应交税费，不计入固定资产成本。',
    expectedSeconds: 20,
    sources: [SRC_ACC],
  },
];

export const MOCK_QUESTIONS: QuestionDTO[] = QUESTION_SEEDS.map((seed, i) => ({
  id: seed.id,
  subject: seed.subject,
  kpIds: seed.kpIds,
  type: seed.type,
  stem: seed.stem,
  options: seed.options,
  answer: seed.answer,
  explanation: seed.explanation,
  difficulty: 3,
  expectedSeconds: seed.expectedSeconds ?? 30,
  examWeight: 0.7,
  examRefs: [`mock-${i + 1}`],
  sources: seed.sources,
  confidence: CONF,
  status: 'published',
  tags: ['mock'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}));

const MOCK_KPS: Record<string, KnowledgePointDTO> = {
  [KP_ACCOUNTING_INV.id]: KP_ACCOUNTING_INV,
  [KP_ACCOUNTING_FA.id]: KP_ACCOUNTING_FA,
  [KP_TAX_VAT.id]: KP_TAX_VAT,
  [KP_LAW_AGENCY.id]: KP_LAW_AGENCY,
};

export const MOCK_CONTENT_SNAPSHOT: ContentSnapshot = {
  manifest: {
    schemaVersion: 1,
    revision: 'sha256:mock',
    builtAt: '2026-12-01T00:00:00.000Z',
    counts: { subjects: FIXTURE_SUBJECTS.length, kps: Object.keys(MOCK_KPS).length, questions: MOCK_QUESTIONS.length },
    files: [{ path: 'mock.json', sha256: 'mock', bytes: 2 }],
  },
  subjects: FIXTURE_SUBJECTS,
  indexes: {
    accounting: {
      subjectId: 'accounting',
      chapters: [
        {
          id: 'ch.mock.accounting.inventory',
          title: '存货',
          order: 1,
          kpIds: [KP_ACCOUNTING_INV.id],
        },
        {
          id: 'ch.mock.accounting.fixed-assets',
          title: '固定资产',
          order: 2,
          kpIds: [KP_ACCOUNTING_FA.id],
        },
      ],
    },
    tax: {
      subjectId: 'tax',
      chapters: [{ id: 'ch.mock.tax.vat', title: '增值税', order: 1, kpIds: [KP_TAX_VAT.id] }],
    },
    law: {
      subjectId: 'law',
      chapters: [{ id: 'ch.mock.law.agency', title: '代理制度', order: 1, kpIds: [KP_LAW_AGENCY.id] }],
    },
  },
  kps: MOCK_KPS,
  questions: Object.fromEntries(MOCK_QUESTIONS.map((q) => [q.id, q])),
  synonyms: { version: 1, map: {} },
};

/** mock 模式的内容状态（直接 ready，不触碰内容仓库）。 */
export const MOCK_CONTENT_STATE: ContentState = {
  status: 'ready',
  snapshot: MOCK_CONTENT_SNAPSHOT,
  error: null,
  isStale: false,
  refresh: () => {},
};

/** URL ?mock=1 或 VITE_FEED_MOCK=1 启用 mock。 */
export function isMockEnabled(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mock') === '1') return true;
    }
  } catch {
    /* ignore */
  }
  try {
    return String(import.meta.env.VITE_FEED_MOCK ?? '') === '1';
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* 内存 API 适配                                                        */
/* ------------------------------------------------------------------ */

export interface MockApi extends ApiClient {
  /** 模拟离线：之后所有调用以 NETWORK 错误 reject。 */
  setOffline(offline: boolean): void;
  isOffline(): boolean;
  /** 重置为初始状态（可改初始题量与已答数）。 */
  reset(options?: { questionIds?: string[]; answeredToday?: number }): void;
  /** 内部状态快照（测试/调试用，返回副本）。 */
  snapshot(): {
    dayKey: string;
    cap: number;
    answered: number;
    correct: number;
    pendingCount: number;
    pins: Pin[];
    served: Record<string, string>;
  };
}

export interface CreateMockApiOptions {
  /** 初始入队题目（默认全部 16 题） */
  questionIds?: string[];
  /** 初始已答数（默认 0） */
  answeredToday?: number;
  /** 初始待答题（+1）即离线：便于演示 outbox（默认 false） */
  offline?: boolean;
  cap?: number;
}

const MOCK_INITIAL_ANSWERED = 0;

export function createMockApi(options: CreateMockApiOptions = {}): MockApi {
  const state = {
    dayKey: MOCK_DAY_KEY,
    cap: options.cap ?? MOCK_CAP,
    answered: options.answeredToday ?? MOCK_INITIAL_ANSWERED,
    correct: 0,
    offline: options.offline ?? false,
    seq: 0,
    items: [] as QueueItemDTO[],
    pins: [] as Pin[],
    served: {} as Record<string, string>,
    reviews: new Map<string, ReviewResponse>(),
    cardStates: {} as Record<string, CardStateDTO>,
    settings: { ...FIXTURE_SETTINGS } as SettingsDTO,
    forgetSeq: 0,
    forgetEvents: new Map<string, ForgetMarkRequest>(),
    feynmanSeq: 0,
    feynmanNotes: [] as FeynmanNote[],
  };

  const countQuestionsForKp = (kpId: string): number =>
    MOCK_QUESTIONS.filter((q) => q.kpIds.includes(kpId)).length;

  const initItems = (questionIds: string[], origin: QueueOrigin = 'new'): void => {
    state.items = [];
    state.seq = 0;
    for (const qid of questionIds) {
      if (!MOCK_CONTENT_SNAPSHOT.questions[qid]) continue;
      state.seq += 1;
      state.items.push({
        queueItemId: `mock-qi-${String(state.seq).padStart(4, '0')}`,
        questionId: qid,
        origin,
        dayKey: state.dayKey,
        status: 'pending',
        state: null,
      });
    }
  };

  initItems(options.questionIds ?? MOCK_QUESTIONS.map((q) => q.id));

  const guard = <T>(fn: () => T): Promise<T> => {
    if (state.offline) {
      return Promise.reject(new ApiClientError(0, 'NETWORK', 'mock offline'));
    }
    try {
      return Promise.resolve(fn());
    } catch (err) {
      return Promise.reject(err);
    }
  };

  const user: UserDTO = { ...FIXTURE_USER, settings: state.settings };

  const clonePin = (p: Pin): Pin => ({ ...p });

  const mock: MockApi = {
    setOffline(offline: boolean) {
      state.offline = offline;
    },
    isOffline() {
      return state.offline;
    },
    reset(resetOptions) {
      state.answered = resetOptions?.answeredToday ?? MOCK_INITIAL_ANSWERED;
      state.correct = 0;
      state.offline = false;
      state.pins = [];
      state.served = {};
      state.reviews = new Map();
      state.cardStates = {};
      state.forgetSeq = 0;
      state.forgetEvents = new Map();
      state.feynmanSeq = 0;
      state.feynmanNotes = [];
      initItems(resetOptions?.questionIds ?? MOCK_QUESTIONS.map((q) => q.id));
    },
    snapshot() {
      return {
        dayKey: state.dayKey,
        cap: state.cap,
        answered: state.answered,
        correct: state.correct,
        pendingCount: state.items.filter((i) => i.status === 'pending').length,
        pins: state.pins.map(clonePin),
        served: { ...state.served },
      };
    },

    /* auth */
    register: (_input: RegisterRequest): Promise<AuthResponse> => guard(() => ({ user })),
    login: (): Promise<AuthResponse> => guard(() => ({ user })),
    logout: (): Promise<void> => guard(() => undefined),
    getMe: (): Promise<MeResponse> => guard(() => ({ user, settings: state.settings })),

    /* study session */
    startStudySession: (): Promise<StudySessionStartResponse> =>
      guard(() => ({ sessionId: 'mock-session', startedAt: isoNow(), dayKey: state.dayKey })),
    heartbeat: () => guard(() => ({ ok: true as const, serverNow: isoNow(), dayKey: state.dayKey })),
    endStudySession: (_input: StudySessionEndRequest) => guard(() => ({ ok: true as const })),

    /* today queue */
    getTodayQueue: (): Promise<TodayDTO> =>
      guard(() => ({
        dayKey: state.dayKey,
        cap: state.cap,
        answeredToday: state.answered,
        pendingCount: state.items.filter((i) => i.status === 'pending').length,
        serverNow: isoNow(),
        items: state.items.map((i) => ({ ...i })),
      })),

    addToQueue: (input: QueueAddRequest): Promise<QueueAddResponse> =>
      guard(() => {
        const existing = state.items.find(
          (i) => i.questionId === input.questionId && i.status === 'pending',
        );
        if (existing) return { item: { ...existing } };
        state.seq += 1;
        const item: QueueItemDTO = {
          queueItemId: `mock-qi-${String(state.seq).padStart(4, '0')}`,
          questionId: input.questionId,
          origin: input.origin,
          dayKey: state.dayKey,
          status: 'pending',
          state: state.cardStates[input.questionId] ?? null,
        };
        state.items.push(item);
        return { item: { ...item } };
      }),

    skipQueueItem: (input: QueueSkipRequest) =>
      guard(() => {
        const item = state.items.find((i) => i.queueItemId === input.queueItemId);
        if (item && item.status === 'pending') item.status = 'skipped';
        return { ok: true as const };
      }),

    serveQueueItem: (input: QueueServeRequest) =>
      guard(() => {
        state.served[input.queueItemId] = input.servedAt ?? isoNow();
        return { ok: true as const };
      }),

    /* review */
    submitReview: (input: ReviewRequest): Promise<ReviewResponse> =>
      guard(() => {
        const existing = state.reviews.get(input.idempotencyKey);
        if (existing) return { ...existing, replayed: true };

        const item = state.items.find((i) => i.queueItemId === input.queueItemId);
        if (input.queueItemId && item && item.status !== 'pending') {
          throw new ApiClientError(409, 'CONFLICT', 'queue item is not pending');
        }

        const prev = state.cardStates[input.questionId] ?? {
          state: 0 as const,
          stability: 0,
          difficulty: 0,
          reps: 0,
          lapses: 0,
          nextDueAt: null,
          lastReviewAt: null,
          elapsedDays: 0,
          scheduledDays: 0,
          lastRating: null,
        };
        const nextState: CardStateDTO = {
          state: Math.min(3, prev.state + 1) as 0 | 1 | 2 | 3,
          stability: prev.stability + 1,
          difficulty: prev.difficulty > 0 ? prev.difficulty : 5,
          reps: prev.reps + 1,
          lapses: prev.lapses + (input.correct ? 0 : 1),
          nextDueAt: new Date(nowMs() + 24 * 60 * 60 * 1000).toISOString(),
          lastReviewAt: isoNow(),
          elapsedDays: prev.elapsedDays,
          scheduledDays: 1,
          lastRating: input.rating,
        };
        state.cardStates[input.questionId] = nextState;
        if (item) item.status = 'done';
        state.answered += 1;
        if (input.correct) state.correct += 1;

        const response: ReviewResponse = {
          ok: true,
          replayed: false,
          state: nextState,
          nextDueAt: nextState.nextDueAt ?? new Date(nowMs()).toISOString(),
          today: { dayKey: state.dayKey, answered: state.answered, cap: state.cap },
        };
        state.reviews.set(input.idempotencyKey, response);
        return response;
      }),

    /* stats */
    getStatsToday: (): Promise<StatsToday> =>
      guard(() => ({
        dayKey: state.dayKey,
        activeMs: 0,
        questionMs: 0,
        answered: state.answered,
        correct: state.correct,
        cap: state.cap,
        streakDays: 1,
      })),
    getStatsWeek: (): Promise<StatsWeek> =>
      guard(() => ({
        fromDayKey: state.dayKey,
        toDayKey: state.dayKey,
        days: [
          {
            dayKey: state.dayKey,
            activeMs: 0,
            questionMs: 0,
            answered: state.answered,
            correct: state.correct,
          },
        ],
        totals: { activeMs: 0, questionMs: 0, answered: state.answered, correct: state.correct },
      })),
    getStatsQuestions: () => guard(() => []),
    getMistakes: () => guard(() => []),
    getRecentSearches: (): Promise<RecentSearchesResponse> => guard(() => []),
    logSearch: () => guard(() => ({ ok: true as const })),

    /* settings */
    getSettings: () => guard(() => state.settings),
    patchSettings: (patch) =>
      guard(() => {
        state.settings = { ...state.settings, ...patch };
        return state.settings;
      }),

    /* pins */
    getPins: (): Promise<PinsResponse> => guard(() => state.pins.map(clonePin)),
    createPin: (input: PinCreateRequest): Promise<PinCreateResponse> =>
      guard(() => {
        const existing = state.pins.find(
          (p) => p.targetType === input.targetType && p.targetId === input.targetId,
        );
        if (existing) return { pin: clonePin(existing) };
        const pin: Pin = {
          id: `pin.mock.${state.pins.length + 1}`,
          targetType: input.targetType as PinTargetType,
          targetId: input.targetId,
          createdAt: isoNow(),
        };
        state.pins.push(pin);
        return { pin: clonePin(pin) };
      }),
    deletePin: (id: string): Promise<void> =>
      guard(() => {
        state.pins = state.pins.filter((p) => p.id !== id);
        return undefined;
      }),

    /* 复盘 / 遗忘曲线 / 手动遗忘标记（docs/08 §4.2，v2 契约） */
    getInsightsOverview: (_days = 30, _signal?: AbortSignal): Promise<InsightsOverviewResponse> =>
      guard(() => ({
        dayKey: state.dayKey,
        streakDays: 1,
        learnedKpCount: Object.keys(state.cardStates).length,
        reviewedToday: state.answered,
        daily: [{ dayKey: state.dayKey, reviews: state.answered, correct: state.correct, studyMs: 0 }],
        recent: [],
        dueForecast: [],
      })),
    getForgetting: (_days = 30, limit = 30, _signal?: AbortSignal): Promise<InsightsForgettingResponse> =>
      guard(() => ({
        dayKey: state.dayKey,
        items: Object.values(MOCK_KPS)
          .slice(0, Math.max(0, limit))
          .map((kp) => ({
            kpId: kp.id,
            title: kp.title,
            subject: kp.subject,
            stability: 0,
            lastReviewAt: null,
            retrievability: 1,
            nextDueAt: null,
            questionCount: countQuestionsForKp(kp.id),
            learned: false,
            marks: [],
            series: [],
          })),
      })),
    markForget: (input: ForgetMarkRequest): Promise<ForgetMarkResponse> =>
      guard(() => {
        state.forgetSeq += 1;
        const eventId = `forget.mock.${state.forgetSeq}`;
        state.forgetEvents.set(eventId, { kpId: input.kpId, kind: input.kind });
        return {
          kpId: input.kpId,
          stability: 0,
          retrievability: input.kind === 'forgot' ? 0.2 : 0.5,
          nextDueAt: null,
          eventId,
          adjustedQuestions: countQuestionsForKp(input.kpId),
        };
      }),
    undoForget: (eventId: string): Promise<ForgetRevertResponse> =>
      guard(() => {
        state.forgetEvents.delete(eventId);
        return { ok: true as const };
      }),

    /* 费曼学习（docs/08 §4.2，v2 契约；mock 返回占位评审结果） */
    reviewFeynman: (_input: FeynmanReviewRequest, _signal?: AbortSignal): Promise<FeynmanReviewResponse> =>
      guard(() => ({
        score: 60,
        verdict: 'partial' as const,
        strengths: [],
        gaps: [],
        suggestions: ['mock 模式：未接入模型评审，仅返回占位结果'],
        model: 'mock-feynman',
      })),
    getFeynmanNotes: (kpId?: string, limit = 20, _signal?: AbortSignal): Promise<FeynmanNotesResponse> =>
      guard(() => ({
        items: state.feynmanNotes.filter((n) => !kpId || n.kpId === kpId).slice(-Math.max(0, limit)),
      })),
    saveFeynmanNote: (input: FeynmanNoteCreateRequest): Promise<FeynmanNoteCreateResponse> =>
      guard(() => {
        state.feynmanSeq += 1;
        const id = `feynman.mock.${state.feynmanSeq}`;
        const note: FeynmanNote = {
          id,
          kpId: input.kpId,
          text: input.text,
          score: input.score ?? null,
          review: input.review ?? null,
          createdAt: isoNow(),
        };
        state.feynmanNotes.push(note);
        return { id };
      }),

    health: () => guard(() => ({ ok: true as const, time: isoNow() })),
  };

  return mock;
}

/** 单例 mock 客户端（?mock=1 演示用）。 */
export const mockApi: MockApi = createMockApi();
