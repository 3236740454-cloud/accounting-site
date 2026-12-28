import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgePointDTO, QuestionDTO, QuestionStat, SubjectIndex, SubjectInfo } from '@accounting/contracts';

const { apiMock, contentMock, toastMock } = vi.hoisted(() => ({
  apiMock: { getStatsQuestions: vi.fn(), addToQueue: vi.fn() },
  contentMock: {
    state: {
      status: 'ready' as string,
      snapshot: null as null | Record<string, unknown>,
      error: null as string | null,
    },
  },
  toastMock: vi.fn(),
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

vi.mock('../../../stores/toast', () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

import { SubjectPage, computeKpMastery } from '../SubjectPage';

const CONF = {
  score: 0.8,
  dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
  level: 'verified' as const,
  computedAt: '2026-12-01T00:00:00.000Z',
};

function kp(id: string, title: string, chapterId: string): KnowledgePointDTO {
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
  };
}

function question(id: string, kpIds: string[]): QuestionDTO {
  return {
    id,
    subject: 'accounting',
    kpIds,
    type: 'single',
    stem: `题干 ${id}`,
    options: [
      { key: 'A', text: '甲' },
      { key: 'B', text: '乙' },
    ],
    answer: ['A'],
    explanation: '',
    difficulty: 0.5,
    expectedSeconds: 60,
    examWeight: 0.5,
    examRefs: [],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: CONF,
    status: 'published',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

const SUBJECT: SubjectInfo = { id: 'accounting', title: '会计', order: 1, role: 'main' } as SubjectInfo;
const INDEX: SubjectIndex = {
  subjectId: 'accounting',
  chapters: [{ id: 'ch1', title: '第一章 存货', order: 1, kpIds: ['kp-a', 'kp-b'] }],
};

const SNAPSHOT = {
  manifest: { revision: 'r1' },
  subjects: [SUBJECT],
  indexes: { accounting: INDEX },
  kps: { 'kp-a': kp('kp-a', '存货的初始计量', 'ch1'), 'kp-b': kp('kp-b', '存货的期末计量', 'ch1') },
  questions: { 'q-a': question('q-a', ['kp-a']), 'q-b': question('q-b', ['kp-b']) },
  synonyms: { version: 1, map: {} },
};

function stat(questionId: string, attempts: number, wrong: number): QuestionStat {
  return {
    questionId,
    attempts,
    wrong,
    errorRate: attempts > 0 ? wrong / attempts : 0,
    lastWrongAt: wrong > 0 ? '2026-12-20T00:00:00.000Z' : null,
  };
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/subjects/:subjectId" element={<SubjectPage />} />
        <Route path="/subjects/comprehensive" element={<div data-testid="comprehensive-route" />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiMock.getStatsQuestions.mockReset().mockResolvedValue([]);
  apiMock.addToQueue.mockReset().mockResolvedValue(undefined);
  toastMock.mockReset();
  contentMock.state = { status: 'ready', snapshot: SNAPSHOT, error: null };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('computeKpMastery', () => {
  const qs = new Map([['kp-a', [question('q-a', ['kp-a'])]]]);
  it('无 stats 或无作答 → 未练', () => {
    expect(computeKpMastery('kp-a', qs, null)).toBe('new');
    expect(computeKpMastery('kp-a', qs, new Map([['q-a', stat('q-a', 0, 0)]]))).toBe('new');
  });
  it('已作答且正确率高 → 已掌握', () => {
    expect(computeKpMastery('kp-a', qs, new Map([['q-a', stat('q-a', 5, 1)]]))).toBe('mastered');
  });
  it('已作答但错误率偏高 → 练习中', () => {
    expect(computeKpMastery('kp-a', qs, new Map([['q-a', stat('q-a', 5, 3)]]))).toBe('learning');
  });
});

describe('SubjectPage', () => {
  it('未知学科显示 EmptyState，并可返回学科列表', async () => {
    renderAt('/subjects/no-such-subject');
    const empty = await screen.findByTestId('subject-unknown');
    expect(empty).toHaveTextContent('未找到该学科');
    expect(empty).toHaveTextContent('没有名为「no-such-subject」的学科');
    expect(within(empty).getByRole('button', { name: '查看全部学科' })).toBeInTheDocument();
  });

  it('内容加载失败显示 ErrorState', async () => {
    contentMock.state = { status: 'error', snapshot: null, error: '内容仓库不可达' };
    renderAt('/subjects/accounting');
    const err = await screen.findByTestId('subject-page-error');
    expect(err).toHaveTextContent('内容加载失败');
    expect(err).toHaveTextContent('内容仓库不可达');
  });

  it('内容加载中显示骨架屏', async () => {
    contentMock.state = { status: 'loading', snapshot: null, error: null };
    renderAt('/subjects/accounting');
    expect(await screen.findByTestId('subject-page-loading')).toBeInTheDocument();
  });

  it('渲染 KPI、章节分组与 KP 卡', async () => {
    apiMock.getStatsQuestions.mockResolvedValue([stat('q-a', 5, 1), stat('q-b', 5, 4)]);
    renderAt('/subjects/accounting');
    await waitFor(() => expect(screen.getByTestId('kpi-mastered')).toHaveTextContent('1'));
    expect(screen.getByTestId('kpi-chapters')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-kps')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-questions')).toHaveTextContent('2');
    expect(screen.getByRole('heading', { name: '第一章 存货' })).toBeInTheDocument();
    expect(screen.getByTestId('kp-card-kp-a')).toBeInTheDocument();
    expect(screen.getByTestId('kp-card-kp-b')).toBeInTheDocument();
    expect(screen.getByTestId('kp-mastery-kp-a')).toHaveTextContent('已掌握');
    expect(screen.getByTestId('kp-mastery-kp-b')).toHaveTextContent('练习中');
    // 章节目录链接锚点
    const tocLink = screen.getByRole('link', { name: /第一章 存货/ });
    expect(tocLink).toHaveAttribute('href', '#chapter-ch1');
  });

  it('展开 KP 详情渲染 blocks，并可「加入今日」（origin=search）', async () => {
    const user = userEvent.setup();
    renderAt('/subjects/accounting');
    const toggle = await screen.findByTestId('kp-toggle-kp-a');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('kp-body-kp-a')).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const body = screen.getByTestId('kp-body-kp-a');
    expect(body).toHaveTextContent('存货的初始计量的正文内容');

    await user.click(screen.getByTestId('kp-add-kp-a'));
    await waitFor(() => expect(apiMock.addToQueue).toHaveBeenCalledWith({ questionId: 'q-a', origin: 'search' }));
    expect(await screen.findByText('已加入今日')).toBeInTheDocument();
    expect(toastMock).toHaveBeenCalledWith('已加入今日队列', 'success');
  });

  it('加入失败时 toast 错误文案且不标记已加入', async () => {
    const user = userEvent.setup();
    apiMock.addToQueue.mockRejectedValueOnce(new Error('boom'));
    renderAt('/subjects/accounting');
    await user.click(await screen.findByTestId('kp-toggle-kp-a'));
    await user.click(screen.getByTestId('kp-add-kp-a'));
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    expect(toastMock).toHaveBeenCalledWith('boom', 'error');
    expect(screen.queryByText('已加入今日')).toBeNull();
  });

  it('深链 ?kp= 自动展开对应知识点', async () => {
    renderAt('/subjects/accounting?kp=kp-b');
    expect(await screen.findByTestId('kp-body-kp-b')).toHaveTextContent('存货的期末计量的正文内容');
    expect(screen.queryByTestId('kp-body-kp-a')).toBeNull();
  });

  it('stats 请求失败时「已掌握」显示占位且页面不崩', async () => {
    apiMock.getStatsQuestions.mockRejectedValueOnce(new Error('stats down'));
    renderAt('/subjects/accounting');
    await waitFor(() => expect(screen.getByTestId('kpi-mastered')).toHaveTextContent('—'));
    expect(screen.getByTestId('kp-card-kp-a')).toBeInTheDocument();
  });

  it('subjectId=comprehensive 重定向到 /subjects/comprehensive', async () => {
    renderAt('/subjects/comprehensive');
    expect(await screen.findByTestId('comprehensive-route')).toBeInTheDocument();
  });
});
