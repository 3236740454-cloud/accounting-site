import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  getMistakes: vi.fn(),
  getStatsQuestions: vi.fn(),
  getRecentSearches: vi.fn(),
  addToQueue: vi.fn(),
  submitAnswer: vi.fn(),
}));

vi.mock('../../../lib/api', () => ({ api: apiMock }));

const contentState = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('../../../lib/content', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/content')>();
  return {
    ...actual,
    useContent: () => contentState.current,
  };
});

import { RightPanel } from '../RightPanel';

function makeQuestion(id: string, stem: string, kpIds: string[]) {
  return {
    id,
    subject: 'tax',
    kpIds,
    type: 'single',
    stem,
    options: [
      { key: 'A', text: '选项甲' },
      { key: 'B', text: '选项乙' },
    ],
    answer: ['A'],
    explanation: '解析文本',
    difficulty: 2,
    expectedSeconds: 60,
    examWeight: 0.5,
    examRefs: [],
    sources: [{ title: '教材', kind: 'textbook' }],
    confidence: { level: 'high', basis: '教材原文' },
    status: 'published',
    tags: ['增值税'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeSnapshot() {
  return {
    manifest: { revision: 'r1' },
    subjects: [],
    indexes: {},
    kps: {
      'kp-vat': { id: 'kp-vat', subject: 'tax', title: '增值税税率', chapterId: 'ch-1', blocks: [], tags: [] },
      'kp-cit': { id: 'kp-cit', subject: 'tax', title: '企业所得税扣除', chapterId: 'ch-2', blocks: [], tags: [] },
    },
    questions: {
      'q-1': makeQuestion('q-1', '关于增值税一般纳税人销售货物适用税率，下列表述正确的是（甲乙丙丁）', ['kp-vat']),
      'q-2': makeQuestion('q-2', '企业所得税税前扣除凭证的表述', ['kp-cit']),
      'q-3': makeQuestion('q-3', '增值税进项税额抵扣', ['kp-vat']),
    },
    synonyms: { groups: [] },
  };
}

function setContentState(overrides: Record<string, unknown> = {}) {
  contentState.current = {
    status: 'ready',
    snapshot: makeSnapshot(),
    error: null,
    isStale: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="loc">{`${loc.pathname}${loc.search}`}</div>;
}

function renderPanel(inDrawer = false) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <LocationProbe />
      <RightPanel inDrawer={inDrawer} />
    </MemoryRouter>,
  );
}

const DEFAULT_MISTAKES = [
  { questionId: 'q-1', wrongCount: 3, lastWrongAt: '2026-12-01T00:00:00.000Z' },
  { questionId: 'q-2', wrongCount: 1, lastWrongAt: '2026-12-02T00:00:00.000Z' },
];

const DEFAULT_STATS = [
  { questionId: 'q-1', attempts: 6, wrong: 3, errorRate: 0.5, lastWrongAt: '2026-12-01T00:00:00.000Z' },
  { questionId: 'q-3', attempts: 2, wrong: 1, errorRate: 0.5, lastWrongAt: null },
  { questionId: 'q-2', attempts: 4, wrong: 1, errorRate: 0.25, lastWrongAt: null },
];

const DEFAULT_SEARCHES = [
  { query: '存货', count: 3, lastAt: '2026-12-03T00:00:00.000Z' },
  { query: '固定资产', count: 1, lastAt: '2026-12-02T00:00:00.000Z' },
  { query: '增值税', count: 2, lastAt: '2026-12-01T00:00:00.000Z' },
];

beforeEach(() => {
  setContentState();
  apiMock.getMistakes.mockReset().mockResolvedValue(DEFAULT_MISTAKES);
  apiMock.getStatsQuestions.mockReset().mockResolvedValue(DEFAULT_STATS);
  apiMock.getRecentSearches.mockReset().mockResolvedValue(DEFAULT_SEARCHES);
  apiMock.addToQueue.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe('RightPanel（05 §3.1）', () => {
  it('渲染 4 个模块：错题前 10 / 易错点 top10 / 近日重复搜索 / 重复做错', async () => {
    renderPanel();
    expect(screen.getByTestId('right-panel')).toBeInTheDocument();
    for (const id of ['rp-mistakes', 'rp-weak-kps', 'rp-recent-searches', 'rp-repeat-wrong']) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(await within(screen.getByTestId('rp-mistakes')).findByText(/关于增值税一般纳税人销售货物适用税率/)).toBeInTheDocument();
    expect(apiMock.getMistakes).toHaveBeenCalledWith(30, expect.any(AbortSignal));
    expect(apiMock.getStatsQuestions).toHaveBeenCalledWith(100, expect.any(AbortSignal));
    expect(apiMock.getRecentSearches).toHaveBeenCalledWith(10, expect.any(AbortSignal));
  });

  it('加载中显示骨架，数据到达后显示错题条数与「错 N 次」', async () => {
    let resolveMistakes: (v: unknown) => void = () => {};
    apiMock.getMistakes.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveMistakes = res;
        }),
    );
    renderPanel();
    expect(screen.getByTestId('rp-mistakes-skeleton')).toBeInTheDocument();
    resolveMistakes(DEFAULT_MISTAKES);
    expect(await within(screen.getByTestId('rp-mistakes')).findByText('错 3 次')).toBeInTheDocument();
    expect(screen.getByTestId('rp-mistakes')).toHaveTextContent('2/10');
  });

  it('错题只取前 10 条', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      questionId: `q-${i + 1}`,
      wrongCount: i + 1,
      lastWrongAt: null,
    }));
    apiMock.getMistakes.mockResolvedValueOnce(many);
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('rp-mistakes')).toHaveTextContent('10/10'));
    const buttons = screen.getByTestId('rp-mistakes').querySelectorAll('button');
    expect(buttons.length).toBe(10);
  });

  it('易错点按统计聚合：错误率与作答次数上屏，点击跳转对应 KP 深链', async () => {
    renderPanel();
    await waitFor(() => {
      const section = screen.getByTestId('rp-weak-kps');
      expect(section).toHaveTextContent('增值税税率');
      expect(section).toHaveTextContent('企业所得税扣除');
    });
    // kp-vat：q-1(6 次，错 3) + q-3(2 次，错 1) = 8 次错 4 → 50%
    const vatBtn = screen.getByRole('button', { name: /增值税税率/ });
    expect(vatBtn).toHaveTextContent('错误率 50%');
    expect(vatBtn).toHaveTextContent('作答 8 次');
    const citBtn = screen.getByRole('button', { name: /企业所得税扣除/ });
    expect(citBtn).toHaveTextContent('错误率 25%');
    expect(citBtn).toHaveTextContent('作答 4 次');

    fireEvent.click(vatBtn);
    expect(screen.getByTestId('loc')).toHaveTextContent('/subjects/tax?kp=kp-vat');
  });

  it('近日重复搜索只保留 count>=2 的词，点击进搜索页并回填 q', async () => {
    renderPanel();
    const section = await screen.findByTestId('rp-recent-searches');
    await waitFor(() => expect(section).toHaveTextContent('存货'));
    expect(section).toHaveTextContent('搜索 3 次');
    expect(section).toHaveTextContent('增值税');
    expect(section).not.toHaveTextContent('固定资产');
    fireEvent.click(screen.getByRole('button', { name: /存货/ }));
    expect(screen.getByTestId('loc')).toHaveTextContent(`/search?q=${encodeURIComponent('存货')}`);
  });

  it('重复做错只保留 wrongCount>=2 的题', async () => {
    renderPanel();
    const section = screen.getByTestId('rp-repeat-wrong');
    await waitFor(() => expect(section).toHaveTextContent('错 3 次'));
    expect(section).not.toHaveTextContent('错 1 次');
    expect(section).toHaveTextContent('1/10');
  });

  it('无数据时四个模块均为 EmptyState', async () => {
    apiMock.getMistakes.mockResolvedValueOnce([]);
    apiMock.getStatsQuestions.mockResolvedValueOnce([]);
    apiMock.getRecentSearches.mockResolvedValueOnce([]);
    renderPanel();
    expect(await screen.findByText('暂无错题')).toBeInTheDocument();
    expect(await screen.findByText('暂无易错点')).toBeInTheDocument();
    expect(await screen.findByText('暂无重复搜索')).toBeInTheDocument();
    expect(await screen.findByText('暂无重复做错')).toBeInTheDocument();
  });

  it('请求失败不崩溃：对应模块显示错误态与重试，其它模块仍正常', async () => {
    apiMock.getMistakes.mockRejectedValueOnce(new Error('错题接口 500'));
    apiMock.getRecentSearches.mockRejectedValueOnce(new Error('搜索接口超时'));
    renderPanel();
    expect(await screen.findByText('错题加载失败')).toBeInTheDocument();
    expect(await screen.findByText('搜索记录加载失败')).toBeInTheDocument();
    // 易错点模块仍正常（重复做错与错题共用 mistakes，同显错误态）
    expect(await within(screen.getByTestId('rp-weak-kps')).findByText('增值税税率')).toBeInTheDocument();
    expect(within(screen.getByTestId('rp-repeat-wrong')).getByText('重复做错加载失败')).toBeInTheDocument();
    // 重试会重新拉取
    apiMock.getMistakes.mockResolvedValueOnce(DEFAULT_MISTAKES);
    fireEvent.click(screen.getAllByRole('button', { name: '重试' })[0]);
    await waitFor(() => expect(apiMock.getMistakes).toHaveBeenCalledTimes(2));
  });

  it('inDrawer 变体使用抽屉 testid', () => {
    renderPanel(true);
    expect(screen.getByTestId('right-panel-drawer')).toBeInTheDocument();
    expect(screen.queryByTestId('right-panel')).toBeNull();
  });

  it('点击错题打开题目详情弹层', async () => {
    renderPanel();
    const btn = await within(screen.getByTestId('rp-mistakes')).findByRole('button', { name: /关于增值税一般纳税人/ });
    fireEvent.click(btn);
    expect(await screen.findByText('解析文本')).toBeInTheDocument();
  });
});
