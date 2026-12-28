import type { UserDTO } from './auth';
import type { CardStateDTO, TodayDTO } from './study';
import type {
  ConfidenceDTO,
  KnowledgePointDTO,
  Manifest,
  QuestionDTO,
  SubjectInfo,
} from './content';
import type { SettingsDTO } from './settings';
import { DEFAULT_SETTINGS } from './settings';
import type { InsightsForgettingResponse, InsightsOverviewResponse } from './insights';
import type { FeynmanReviewResponse } from './feynman';

/** 供 T03 / T06 / T07 / T08 与测试共用的最小合法夹具（示例数据，非教学内容）。 */
export const FIXTURE_CONFIDENCE: ConfidenceDTO = {
  score: 0.888,
  dims: { sourceLevel: 0.85, examCorroboration: 1, timeliness: 1, crossSource: 0.7 },
  level: 'verified',
  computedAt: '2026-12-01T00:00:00.000Z',
};

export const FIXTURE_SUBJECTS: SubjectInfo[] = [
  { id: 'accounting', title: '会计学', order: 1, role: 'main' },
  { id: 'audit', title: '审计', order: 2, role: 'branch' },
  { id: 'fm', title: '财务成本管理', order: 3, role: 'branch' },
  { id: 'tax', title: '税法', order: 4, role: 'branch' },
  { id: 'law', title: '经济法', order: 5, role: 'branch' },
  { id: 'strategy-risk', title: '战略与风控', order: 6, role: 'branch' },
  { id: 'comprehensive', title: '综合素质', order: 7, role: 'system' },
];

export const FIXTURE_KP: KnowledgePointDTO = {
  id: 'kp.accounting.inventory-measurement',
  subject: 'accounting',
  title: '存货的初始计量',
  chapterId: 'ch.accounting.inventory',
  parentId: null,
  order: 1,
  summary: '外购存货按采购成本计量，加工取得按采购成本加加工成本计量。',
  blocks: [
    { kind: 'text', text: '存货成本包括采购成本、加工成本和其他成本。' },
    {
      kind: 'callout',
      tone: 'trap',
      text: '非正常消耗的直接材料、直接人工和制造费用不计入存货成本。',
    },
    {
      kind: 'table',
      headers: ['取得方式', '初始计量'],
      rows: [
        ['外购', '采购成本'],
        ['加工取得', '采购成本 + 加工成本'],
      ],
    },
  ],
  examWeight: 0.8,
  tags: ['存货', '初始计量'],
  sources: [{ sourceId: 'src.mof-2025-accounting', locator: '第三章 存货 第一节' }],
  confidence: FIXTURE_CONFIDENCE,
  status: 'published',
  updatedAt: '2026-12-01T00:00:00.000Z',
  aliases: ['存货成本', '采购成本'],
  sectionId: 'ch.accounting.inventory.s1',
  examVariants: [
    {
      id: 'ev.inventory-measurement.1',
      title: '外购存货成本的构成判断',
      kind: 'judgment',
      prompt: '下列各项中，不应计入外购存货成本的是（ ）。',
      traps: '运输途中的非正常损耗计入当期损益；合理损耗计入采购成本。',
      difficulty: 3,
      frequency: 'high',
    },
    {
      id: 'ev.inventory-measurement.2',
      title: '加工取得存货成本的计算',
      kind: 'calc',
      prompt: '计算委托加工物资收回时的入账成本。',
      traps: '消费税组成计税价格与可抵扣进项的区分。',
      difficulty: 4,
      frequency: 'mid',
    },
  ],
  examples: [
    {
      title: '制造业企业外购原材料',
      text: '甲公司外购一批原材料，发票价款 100 万元、入库前挑选整理费 2 万元、运输途中合理损耗 0.5 万元，则入账成本为 102 万元。',
      sourceId: 'src.mof-2025-accounting',
    },
  ],
  relations: [{ type: 'next', target: 'kp.accounting.debt-and-credit' }],
  quotes: [
    {
      sourceId: 'src.mof-2025-accounting',
      locator: '第三章 存货 第一节',
      text: '存货应当按照成本进行初始计量。存货成本包括采购成本、加工成本和其他成本。',
    },
  ],
};

/** v2：南哥点名的「借贷记账法」KP 夹具（含别名；搜索应命中）。 */
export const FIXTURE_KP_DEBT: KnowledgePointDTO = {
  id: 'kp.accounting.debt-and-credit',
  subject: 'accounting',
  title: '借贷记账法',
  chapterId: 'ch.accounting.fundamentals',
  parentId: null,
  order: 2,
  summary: '借贷记账法是以“有借必有贷、借贷必相等”为记账规则的复式记账方法。',
  blocks: [
    { kind: 'text', text: '借贷记账法以“借”“贷”为记账符号，对每项经济业务在两个或两个以上账户中相互联系地登记。' },
    { kind: 'callout', tone: 'trap', text: '“借”并不等于增加，“贷”并不等于减少，须结合账户类别判断方向。' },
  ],
  examWeight: 0.7,
  tags: ['会计基础', '记账方法'],
  sources: [{ sourceId: 'src.cicpa-2026-syllabus', locator: '会计 第一章 第二节' }],
  confidence: FIXTURE_CONFIDENCE,
  status: 'published',
  updatedAt: '2026-12-01T00:00:00.000Z',
  aliases: ['复式记账', '借贷记账', '借贷复式记账法'],
  sectionId: 'ch.accounting.fundamentals.s2',
  examVariants: [
    {
      id: 'ev.debt-and-credit.1',
      title: '借贷方向对会计要素增减的判断',
      kind: 'judgment',
      prompt: '资产类账户借方登记增加还是减少？',
      traps: '成本类、费用类账户与资产类同向；负债、所有者权益、收入类相反。',
      difficulty: 2,
      frequency: 'high',
    },
  ],
  examples: [
    {
      title: '用银行存款购买原材料',
      text: '借：原材料；贷：银行存款——资产内部一增一减，借贷金额相等。',
    },
  ],
  relations: [{ type: 'prereq', target: 'kp.accounting.inventory-measurement' }],
  quotes: [
    {
      sourceId: 'src.cicpa-2026-syllabus',
      locator: '会计 第一章 第二节',
      text: '借贷记账法以“借”“贷”为记账符号，遵循“有借必有贷，借贷必相等”的记账规则。',
    },
  ],
};

export const FIXTURE_QUESTION: QuestionDTO = {
  id: 'q.accounting.202612.0001',
  subject: 'accounting',
  kpIds: ['kp.accounting.inventory-measurement'],
  type: 'single',
  stem: '下列各项中，不应计入外购存货成本的是（ ）。',
  options: [
    { key: 'A', text: '购买价款' },
    { key: 'B', text: '入库前的挑选整理费' },
    { key: 'C', text: '运输途中的非正常损耗' },
    { key: 'D', text: '运输途中的合理损耗' },
  ],
  answer: ['C'],
  explanation:
    '运输途中的非正常损耗属于非正常消耗，计入当期损益，不计入存货采购成本。',
  difficulty: 3,
  expectedSeconds: 45,
  examWeight: 0.8,
  examRefs: ['2025-CPA-会计-单选-03'],
  sources: [{ sourceId: 'src.mof-2025-accounting', locator: '第三章 存货 第一节' }],
  confidence: FIXTURE_CONFIDENCE,
  status: 'published',
  tags: ['存货', '初始计量'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

export const FIXTURE_CARD_STATE: CardStateDTO = {
  state: 0,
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

export const FIXTURE_TODAY: TodayDTO = {
  dayKey: '2026-12-28',
  cap: 150,
  answeredToday: 0,
  pendingCount: 1,
  serverNow: '2026-12-28T02:00:00.000Z',
  items: [
    {
      queueItemId: '00000000-0000-4000-8000-000000000001',
      questionId: FIXTURE_QUESTION.id,
      origin: 'new',
      dayKey: '2026-12-28',
      status: 'pending',
      state: null,
    },
  ],
};

export const FIXTURE_SETTINGS: SettingsDTO = { ...DEFAULT_SETTINGS };

export const FIXTURE_USER: UserDTO = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'demo@example.com',
  displayName: '示例用户',
  createdAt: '2026-12-01T00:00:00.000Z',
  settings: FIXTURE_SETTINGS,
};

export const FIXTURE_MANIFEST: Manifest = {
  schemaVersion: 1,
  revision: `sha256:${'0'.repeat(64)}`,
  builtAt: '2026-12-01T00:00:00.000Z',
  counts: { subjects: 7, kps: 2, questions: 1 },
  files: [{ path: 'subjects.json', sha256: '0'.repeat(64), bytes: 2 }],
};

/** v2 夹具：复盘总览。 */
export const FIXTURE_INSIGHTS_OVERVIEW: InsightsOverviewResponse = {
  dayKey: '2026-12-28',
  streakDays: 3,
  learnedKpCount: 2,
  reviewedToday: 1,
  daily: [
    { dayKey: '2026-12-27', reviews: 2, correct: 1, studyMs: 120000 },
    { dayKey: '2026-12-28', reviews: 1, correct: 1, studyMs: 60000 },
  ],
  recent: [
    {
      kpId: FIXTURE_KP.id,
      title: FIXTURE_KP.title,
      subject: 'accounting',
      lastReviewedAt: '2026-12-28T02:00:00.000Z',
      stability: 3.2,
      retrievability: 0.81,
    },
  ],
  dueForecast: [{ dayKey: '2026-12-29', count: 1 }],
};

/** v2 夹具：遗忘曲线。 */
export const FIXTURE_FORGETTING: InsightsForgettingResponse = {
  dayKey: '2026-12-28',
  items: [
    {
      kpId: FIXTURE_KP.id,
      title: FIXTURE_KP.title,
      subject: 'accounting',
      stability: 3.2,
      lastReviewAt: '2026-12-28T02:00:00.000Z',
      retrievability: 0.81,
      nextDueAt: '2026-12-31T16:00:00.000Z',
      questionCount: 2,
      learned: true,
      marks: [],
      series: [
        { day: 0, retention: 0.81 },
        { day: 1, retention: 0.74 },
        { day: 2, retention: 0.68 },
      ],
    },
  ],
};

/** v2 夹具：费曼批改结果。 */
export const FIXTURE_FEYNMAN_REVIEW: FeynmanReviewResponse = {
  score: 78,
  verdict: 'partial',
  strengths: ['讲清了借贷记账法的记账规则'],
  gaps: ['没有说明“借”“贷”方向与账户类别的关系'],
  suggestions: ['用一个“用银行存款购买原材料”的例子把方向讲清楚'],
  model: 'deepseek-flash',
};
