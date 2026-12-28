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

/** 供 T03 / T06 / T07 / T08 与测试共用的最小合法夹具（示例数据，非教学内容）。 */
export const FIXTURE_CONFIDENCE: ConfidenceDTO = {
  score: 0.888,
  dims: { sourceLevel: 0.85, examCorroboration: 1, timeliness: 1, crossSource: 0.7 },
  level: 'verified',
  computedAt: '2026-12-01T00:00:00.000Z',
};

export const FIXTURE_SUBJECTS: SubjectInfo[] = [
  { id: 'accounting', title: '会计学', order: 1, role: 'main' },
  { id: 'tax', title: '税法', order: 2, role: 'branch' },
  { id: 'law', title: '经济法', order: 3, role: 'branch' },
  { id: 'strategy-risk', title: '战略与风控', order: 4, role: 'branch' },
  { id: 'comprehensive', title: '综合素质', order: 5, role: 'system' },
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
  counts: { subjects: 5, kps: 1, questions: 1 },
  files: [{ path: 'subjects.json', sha256: '0'.repeat(64), bytes: 2 }],
};
