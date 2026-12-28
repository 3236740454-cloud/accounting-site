import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgePointDTO, SubjectInfo } from '@accounting/contracts';

const { apiMock, contentMock } = vi.hoisted(() => ({
  apiMock: { getStatsQuestions: vi.fn(), addToQueue: vi.fn() },
  contentMock: {
    state: {
      status: 'ready' as string,
      snapshot: null as null | Record<string, unknown>,
      error: null as string | null,
    },
  },
}));

vi.mock('../../../lib/api', () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return { api: apiMock, ApiClientError };
});

vi.mock('../../../lib/content', () => ({
  useContent: () => ({
    ...contentMock.state,
    isStale: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock('../../../stores/toast', () => ({ toast: vi.fn() }));

import { SubjectListPage } from '../SubjectListPage';
import { SubjectPage } from '../SubjectPage';

const CONF = {
  score: 0.8,
  dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
  level: 'verified' as const,
  computedAt: '2026-12-01T00:00:00.000Z',
};

function kp(id: string, title: string, chapterId: string, patch: Partial<KnowledgePointDTO> = {}): KnowledgePointDTO {
  return {
    id,
    subject: 'accounting',
    title,
    chapterId,
    parentId: null,
    order: 1,
    summary: `${title}的摘要`,
    blocks: [{ kind: 'text', text: `${title}的正文内容` }],
    examWeight: 0.5,
    tags: ['存货'],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: CONF,
    status: 'published',
    updatedAt: '2026-12-01T00:00:00.000Z',
    aliases: [],
    sectionId: null,
    examVariants: [],
    examples: [],
    relations: [],
    quotes: [],
    ...patch,
  };
}

const SEVEN_SUBJECTS: SubjectInfo[] = [
  { id: 'accounting', title: '会计', order: 1, role: 'main' },
  { id: 'audit', title: '审计', order: 2, role: 'branch' },
  { id: 'fm', title: '财务成本管理', order: 3, role: 'branch' },
  { id: 'tax', title: '税法', order: 4, role: 'branch' },
  { id: 'law', title: '经济法', order: 5, role: 'branch' },
  { id: 'strategy-risk', title: '公司战略与风险管理', order: 6, role: 'branch' },
  { id: 'comprehensive', title: '综合阶段', order: 7, role: 'system' },
];

const INDEX = {
  subjectId: 'accounting',
  chapters: [{ id: 'ch1', title: '第一章 存货', order: 1, kpIds: ['kp-a', 'kp-b'] }],
};

const KP_A = kp('kp-a', '存货的初始计量', 'ch1', {
  aliases: ['存货成本', '取得成本'],
  examVariants: [
    {
      id: 'ev1',
      kind: 'calc',
      title: '外购存货入账成本',
      prompt: '计算外购原材料的入账成本',
      traps: '漏算合理损耗',
      frequency: 'high',
    },
  ],
  examples: [{ title: '制造业采购', text: '某企业采购原材料一批……', sourceId: 'src-cas' }],
  quotes: [{ sourceId: 'src-cas', locator: '第 2 章 §3', text: '存货应当按照成本进行初始计量。' }],
  relations: [
    { type: 'prereq', target: 'kp-b', note: '先掌握初始计量' },
    { type: 'confuse', target: 'kp-missing' },
  ],
});

const KP_B = kp('kp-b', '存货的期末计量', 'ch1');

const SNAPSHOT = {
  manifest: { revision: 'r2' },
  subjects: SEVEN_SUBJECTS,
  indexes: {
    accounting: INDEX,
    audit: { subjectId: 'audit', chapters: [] },
    fm: { subjectId: 'fm', chapters: [] },
    tax: { subjectId: 'tax', chapters: [] },
    law: { subjectId: 'law', chapters: [] },
    'strategy-risk': { subjectId: 'strategy-risk', chapters: [] },
  },
  kps: { 'kp-a': KP_A, 'kp-b': KP_B },
  questions: {},
  synonyms: { version: 1, map: {} },
};

function renderSubject(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/subjects/:subjectId" element={<SubjectPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiMock.getStatsQuestions.mockReset().mockResolvedValue([]);
  apiMock.addToQueue.mockReset().mockResolvedValue(undefined);
  contentMock.state = { status: 'ready', snapshot: SNAPSHOT, error: null };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SubjectPage v2：KP 详情新字段', () => {
  it('展开 KP 后渲染别名 / 考法变种 / 例子 / 原文摘录 / 关联知识点', async () => {
    const user = userEvent.setup();
    renderSubject('/subjects/accounting');
    await user.click(await screen.findByTestId('kp-toggle-kp-a'));

    const extras = screen.getByTestId('kp-extras-kp-a');
    expect(extras).toBeInTheDocument();

    // 别名
    const aliases = screen.getByTestId('kp-aliases-kp-a');
    expect(aliases).toHaveTextContent('存货成本');
    expect(aliases).toHaveTextContent('取得成本');

    // 考法变种：kind 标签 + title + prompt + traps + frequency
    const variant = screen.getByTestId('kp-exam-variant-kp-a-ev1');
    expect(variant).toHaveTextContent('计算');
    expect(variant).toHaveTextContent('外购存货入账成本');
    expect(variant).toHaveTextContent('典型设问：计算外购原材料的入账成本');
    expect(variant).toHaveTextContent('易错陷阱：漏算合理损耗');
    expect(screen.getByTestId('kp-variant-frequency-kp-a-ev1')).toHaveTextContent('高频');

    // 例子
    const example = screen.getByTestId('kp-example-kp-a-0');
    expect(example).toHaveTextContent('制造业采购');
    expect(example).toHaveTextContent('某企业采购原材料一批……');
    expect(example).toHaveTextContent('来源：src-cas');

    // 原文摘录：text + sourceId + locator
    expect(screen.getByTestId('kp-quote-kp-a-0')).toHaveTextContent('存货应当按照成本进行初始计量。');
    expect(screen.getByTestId('kp-quote-source-kp-a-0')).toHaveTextContent('src-cas');
    expect(screen.getByTestId('kp-quote-locator-kp-a-0')).toHaveTextContent('第 2 章 §3');

    // 关联知识点：目标 KP 可点击跳转；缺失目标优雅降级
    const link = screen.getByTestId('kp-relation-link-kp-a-0');
    expect(link).toHaveTextContent('存货的期末计量');
    expect(link).toHaveAttribute('href', '/subjects/accounting?kp=kp-b#chapter-ch1');
    expect(screen.getByTestId('kp-relation-kp-a-0')).toHaveTextContent('前置');
    expect(screen.getByTestId('kp-relation-kp-a-0')).toHaveTextContent('先掌握初始计量');
    expect(screen.getByTestId('kp-relation-missing-kp-a-1')).toHaveTextContent('kp-missing');
  });

  it('点击关联知识点链接跳转到目标 KP 并自动展开', async () => {
    const user = userEvent.setup();
    renderSubject('/subjects/accounting');
    await user.click(await screen.findByTestId('kp-toggle-kp-a'));
    await user.click(screen.getByTestId('kp-relation-link-kp-a-0'));

    const bodyB = await screen.findByTestId('kp-body-kp-b');
    expect(bodyB).toHaveTextContent('存货的期末计量的正文内容');
  });

  it('v2 字段全空（旧内容）时不渲染扩展区块', async () => {
    const user = userEvent.setup();
    renderSubject('/subjects/accounting');
    await user.click(await screen.findByTestId('kp-toggle-kp-b'));
    expect(screen.getByTestId('kp-body-kp-b')).toHaveTextContent('存货的期末计量的正文内容');
    expect(screen.queryByTestId('kp-extras-kp-b')).toBeNull();
  });
});

describe('7 学科显示（docs/08 §5.5）', () => {
  it('SubjectListPage 动态渲染全部 7 个学科卡片与路由', () => {
    render(
      <MemoryRouter initialEntries={['/subjects']}>
        <SubjectListPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('subject-list-page')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^subject-card-/)).toHaveLength(7);
    for (const id of ['accounting', 'audit', 'fm', 'tax', 'law', 'strategy-risk', 'comprehensive']) {
      expect(screen.getByTestId(`subject-card-${id}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('subject-card-audit')).toHaveAttribute('href', '/subjects/audit');
    expect(screen.getByTestId('subject-card-fm')).toHaveAttribute('href', '/subjects/fm');
    expect(screen.getByTestId('subject-card-comprehensive')).toHaveAttribute('href', '/subjects/comprehensive');
    expect(within(screen.getByTestId('subject-card-fm')).getByText('财务成本管理')).toBeInTheDocument();
  });

  it('新增学科（audit / fm）可进入学科页并展示标题与空章节提示', async () => {
    contentMock.state = {
      status: 'ready',
      snapshot: SNAPSHOT,
      error: null,
    };
    renderSubject('/subjects/audit');
    await waitFor(() => expect(screen.getByRole('heading', { name: '审计' })).toBeInTheDocument());
    expect(screen.getByTestId('kpi-chapters')).toHaveTextContent('0');
  });
});
