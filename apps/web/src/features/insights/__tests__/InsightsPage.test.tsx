import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ForgettingItem,
  InsightsOverviewResponse,
  KnowledgePointDTO,
} from '@accounting/contracts';

const { apiMock, contentMock, toastMock } = vi.hoisted(() => ({
  apiMock: {
    getInsightsOverview: vi.fn(),
    getForgetting: vi.fn(),
    markForget: vi.fn(),
    undoForget: vi.fn(),
  },
  contentMock: {
    snapshot: null as null | Record<string, unknown>,
  },
  toastMock: vi.fn(),
}));

vi.mock('../../../lib/api', () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    details?: unknown;
    constructor(status: number, code: string, message: string, details?: unknown) {
      super(message);
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }
  return { api: apiMock, ApiClientError };
});

vi.mock('../../../lib/content', () => ({
  useContent: () => ({
    status: 'ready',
    snapshot: contentMock.snapshot,
    error: null,
    isStale: false,
    isRefreshing: false,
    refresh: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock('../../../stores/toast', () => ({ toast: toastMock }));

import { ApiClientError } from '../../../lib/api';
import { InsightsPage } from '../InsightsPage';

const DAY = '2026-12-28';

function makeKp(partial: Partial<KnowledgePointDTO> & { id: string }): KnowledgePointDTO {
  return {
    subject: 'accounting',
    title: '默认标题',
    chapterId: 'ch1',
    parentId: null,
    order: 1,
    summary: '',
    blocks: [],
    examWeight: 0.5,
    tags: [],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: {
      score: 0.8,
      dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
      level: 'verified',
      computedAt: '2026-12-01T00:00:00.000Z',
    },
    status: 'published',
    updatedAt: '2026-12-01T00:00:00.000Z',
    aliases: [],
    sectionId: null,
    examVariants: [],
    examples: [],
    relations: [],
    quotes: [],
    ...partial,
  };
}

function makeOverview(partial: Partial<InsightsOverviewResponse> = {}): InsightsOverviewResponse {
  return {
    dayKey: DAY,
    streakDays: 5,
    learnedKpCount: 12,
    reviewedToday: 7,
    daily: [
      { dayKey: '2026-12-26', reviews: 10, correct: 8, studyMs: 600000 },
      { dayKey: '2026-12-27', reviews: 20, correct: 16, studyMs: 1200000 },
      { dayKey: '2026-12-28', reviews: 7, correct: 5, studyMs: 60000 },
    ],
    recent: [
      {
        kpId: 'kp-1',
        title: '存货的初始计量',
        subject: 'accounting',
        lastReviewedAt: '2026-12-28T08:00:00.000Z',
        stability: 3.2,
        retrievability: 0.82,
      },
      {
        kpId: 'kp-2',
        title: '固定资产折旧',
        subject: 'accounting',
        lastReviewedAt: '2026-12-27T08:00:00.000Z',
        stability: 1.5,
        retrievability: 0.4,
      },
    ],
    dueForecast: [{ dayKey: DAY, count: 5 }],
    ...partial,
  };
}

function makeItem(partial: Partial<ForgettingItem> & { kpId: string }): ForgettingItem {
  return {
    title: '知识点',
    subject: 'accounting',
    stability: 3,
    lastReviewAt: '2026-12-28T08:00:00.000Z',
    retrievability: 0.8,
    nextDueAt: '2026-12-30T08:00:00.000Z',
    questionCount: 4,
    learned: true,
    marks: [],
    series: [
      { day: 0, retention: 0.8 },
      { day: 1, retention: 0.66 },
      { day: 7, retention: 0.35 },
    ],
    ...partial,
  };
}

const ITEMS: ForgettingItem[] = [
  makeItem({
    kpId: 'kp-1',
    title: '存货的初始计量',
    retrievability: 0.82,
    marks: [{ kind: 'fuzzy', at: '2026-12-28T09:00:00.000Z', eventId: 'ev-1' }],
  }),
  makeItem({
    kpId: 'kp-2',
    title: '固定资产折旧',
    retrievability: 0.4,
    stability: 1.5,
    marks: [],
  }),
];

function setSnapshot() {
  contentMock.snapshot = {
    subjects: [
      { id: 'accounting', title: '会计', order: 1 },
      { id: 'audit', title: '审计', order: 2 },
    ],
    kps: {
      'kp-1': makeKp({
        id: 'kp-1',
        title: '存货的初始计量',
        relations: [{ type: 'prereq', target: 'kp-2', note: '先修' }],
      }),
      'kp-2': makeKp({ id: 'kp-2', title: '固定资产折旧' }),
    },
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname + location.search}</div>;
}

function renderPage(initial = '/insights') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/feynman" element={<LocationProbe />} />
        <Route path="/" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setSnapshot();
  apiMock.getInsightsOverview.mockResolvedValue(makeOverview());
  apiMock.getForgetting.mockResolvedValue({ dayKey: DAY, items: ITEMS });
  apiMock.markForget.mockResolvedValue({
    kpId: 'kp-1',
    stability: 1,
    retrievability: 0.5,
    nextDueAt: '2026-12-29T00:00:00.000Z',
    eventId: 'ev-2',
    adjustedQuestions: 2,
  });
  apiMock.undoForget.mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
});

describe('InsightsPage：学习概览', () => {
  it('渲染 KPI、每日柱状图与最近学习；柱状图按天出柱', async () => {
    renderPage();
    expect(await screen.findByTestId('insights-kpis')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-streak')).toHaveTextContent('5 天');
    expect(screen.getByTestId('kpi-learned')).toHaveTextContent('12');
    expect(screen.getByTestId('kpi-reviews')).toHaveTextContent('37');
    expect(screen.getByTestId('kpi-accuracy')).toHaveTextContent('78%');
    expect(screen.getByTestId('kpi-duration')).toHaveTextContent('31 分钟');
    expect(screen.getByText(/今日已复习/).closest('p')).toHaveTextContent('7');
    // 有 3 天有复习记录 → 3 根柱
    expect(document.querySelectorAll('[data-testid^="bar-"]').length).toBe(3);
    const recent = screen.getByTestId('recent-list');
    expect(recent).toHaveTextContent('存货的初始计量');
    expect(recent).toHaveTextContent('固定资产折旧');
  });

  it('无学习记录时：概览/最近学习/遗忘曲线/图谱分别展示空态', async () => {
    apiMock.getInsightsOverview.mockResolvedValue(
      makeOverview({
        streakDays: 0,
        learnedKpCount: 0,
        reviewedToday: 0,
        daily: [{ dayKey: '2026-12-28', reviews: 0, correct: 0, studyMs: 0 }],
        recent: [],
      }),
    );
    apiMock.getForgetting.mockResolvedValue({ dayKey: DAY, items: [] });
    renderPage();
    const empty = await screen.findByTestId('forget-empty');
    expect(empty).toHaveTextContent('还没有学习记录');
    expect(empty).toHaveTextContent('去今日刷题');
    expect(screen.getByText('近 30 天还没有做题记录')).toBeInTheDocument();
    expect(screen.getByTestId('graph-section')).toHaveTextContent('还没有可展示的图谱');
    expect(screen.getByTestId('kpi-accuracy')).toHaveTextContent('—');
    expect(screen.queryByTestId('forgetting-curve')).not.toBeInTheDocument();
  });

  it('概览与遗忘曲线加载失败时展示错误态，点重试重新请求', async () => {
    apiMock.getInsightsOverview.mockRejectedValueOnce(new Error('boom'));
    apiMock.getForgetting.mockRejectedValueOnce(new Error('boom'));
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('学习概览加载失败')).toBeInTheDocument();
    expect(screen.getByText('遗忘曲线加载失败')).toBeInTheDocument();
    const retryButtons = screen.getAllByRole('button', { name: '重试' });
    expect(retryButtons.length).toBeGreaterThanOrEqual(2);
    // 两个区块各自重试：先重试概览（成功后该错误态消失），再重试遗忘曲线
    await user.click(retryButtons[0]);
    await waitFor(() => {
      expect(apiMock.getInsightsOverview).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByTestId('insights-kpis')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => {
      expect(apiMock.getForgetting).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByTestId('forgetting-list')).toBeInTheDocument();
  });
});

describe('InsightsPage：遗忘曲线与手动标记', () => {
  it('默认选中列表第一项并渲染遗忘曲线 + 标题/Marks/去费曼链接', async () => {
    renderPage();
    const list = await screen.findByTestId('forgetting-list');
    expect(list).toHaveTextContent('存货的初始计量');
    expect(list).toHaveTextContent('固定资产折旧');
    expect(screen.getByTestId('kp-item-kp-1')).toHaveAttribute('data-selected', 'true');
    // 默认选中 kp-1 → 曲线 aria-label 带标题
    expect(screen.getByLabelText('存货的初始计量 未来 30 天遗忘曲线')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /去费曼讲解/ });
    expect(link).toHaveAttribute('href', '/feynman?kp=kp-1');
    // 已有标记 ev-1 → 撤销按钮出现
    expect(screen.getByTestId('undo-ev-1')).toBeInTheDocument();
  });

  it('点「忘了」→ POST /api/insights/forget，成功后提示并刷新两个列表', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('mark-forgot-kp-1'));
    await waitFor(() => {
      expect(apiMock.markForget).toHaveBeenCalledWith({ kpId: 'kp-1', kind: 'forgot' });
    });
    expect(toastMock).toHaveBeenCalledWith('已标记「忘了」：相关 2 道题已提前到期', 'success');
    await waitFor(() => {
      expect(apiMock.getForgetting).toHaveBeenCalledTimes(2);
      expect(apiMock.getInsightsOverview).toHaveBeenCalledTimes(2);
    });
  });

  it('点「模糊」→ POST kind=fuzzy，提示文案区分', async () => {
    const user = userEvent.setup();
    apiMock.markForget.mockResolvedValue({
      kpId: 'kp-2',
      stability: 2,
      retrievability: 0.6,
      nextDueAt: null,
      eventId: 'ev-3',
      adjustedQuestions: 0,
    });
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('mark-fuzzy-kp-2'));
    await waitFor(() => {
      expect(apiMock.markForget).toHaveBeenCalledWith({ kpId: 'kp-2', kind: 'fuzzy' });
    });
    expect(toastMock).toHaveBeenCalledWith('已标记「模糊」：该知识点暂无待强化题目', 'success');
  });

  it('标记失败 NO_LEARNING → 提示先做几道题，不刷新列表', async () => {
    const user = userEvent.setup();
    apiMock.markForget.mockRejectedValue(new ApiClientError(409, 'NO_LEARNING', '还没有学习记录'));
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('mark-forgot-kp-1'));
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('该知识点还没有学习记录，先做几道题再标记', 'warn');
    });
    expect(apiMock.getForgetting).toHaveBeenCalledTimes(1);
  });

  it('标记失败（非 NO_LEARNING）→ 通用失败提示', async () => {
    const user = userEvent.setup();
    apiMock.markForget.mockRejectedValue(new ApiClientError(500, 'INTERNAL', 'boom'));
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('mark-fuzzy-kp-1'));
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('标记未成功，请稍后重试', 'error');
    });
  });

  it('点「撤销」→ DELETE /api/insights/forget/:eventId，成功后提示并刷新', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('undo-ev-1'));
    await waitFor(() => {
      expect(apiMock.undoForget).toHaveBeenCalledWith('ev-1');
    });
    expect(toastMock).toHaveBeenCalledWith('已撤销标记，相关题目的复习计划已恢复', 'success');
    await waitFor(() => {
      expect(apiMock.getForgetting).toHaveBeenCalledTimes(2);
    });
  });

  it('撤销失败 → 错误提示', async () => {
    const user = userEvent.setup();
    apiMock.undoForget.mockRejectedValue(new ApiClientError(404, 'NOT_FOUND', 'gone'));
    renderPage();
    await screen.findByTestId('forgetting-list');
    await user.click(screen.getByTestId('undo-ev-1'));
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith('撤销未成功，请稍后重试', 'error');
    });
  });
});

describe('InsightsPage：关联图谱与选中联动', () => {
  it('图谱节点含 learned 项与关系目标；点击节点切换曲线', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('forgetting-list');
    expect(screen.getByTestId('relation-graph')).toBeInTheDocument();
    expect(screen.getByTestId('relation-node-kp-1')).toBeInTheDocument();
    expect(screen.getByTestId('relation-node-kp-2')).toBeInTheDocument();
    // kp-1 → kp-2 的 prereq 边被映射为 prerequisite
    expect(screen.getByTestId('relation-edge-kp-1-kp-2-prerequisite')).toBeInTheDocument();

    await user.click(screen.getByTestId('relation-node-kp-2'));
    expect(await screen.findByLabelText('固定资产折旧 未来 30 天遗忘曲线')).toBeInTheDocument();
    expect(screen.getByTestId('kp-item-kp-2')).toHaveAttribute('data-selected', 'true');
  });

  it('选中的是「未学」知识（只在最近学习/图谱里）时，曲线区展示未学空态并可去费曼', async () => {
    const user = userEvent.setup();
    apiMock.getInsightsOverview.mockResolvedValue(
      makeOverview({
        recent: [
          {
            kpId: 'kp-3',
            title: '会计信息质量要求',
            subject: 'accounting',
            lastReviewedAt: null,
            stability: 0,
            retrievability: 0,
          },
        ],
      }),
    );
    contentMock.snapshot = {
      ...(contentMock.snapshot as Record<string, unknown>),
      kps: {
        ...((contentMock.snapshot as { kps: Record<string, KnowledgePointDTO> }).kps ?? {}),
        'kp-3': makeKp({ id: 'kp-3', title: '会计信息质量要求' }),
      },
    };
    renderPage();
    await screen.findByTestId('recent-list');
    await user.click(screen.getByRole('button', { name: /会计信息质量要求/ }));
    expect(await screen.findByText('这个知识点还没学过，暂无遗忘曲线。可以先看知识点详情或去费曼讲解。')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: /去费曼讲解/ });
    expect(links.some((a) => a.getAttribute('href') === '/feynman?kp=kp-3')).toBe(true);
    expect(screen.queryByTestId('forgetting-curve')).not.toBeInTheDocument();
  });

  it('series 为空时曲线区展示「暂无预测数据」空态', async () => {
    apiMock.getForgetting.mockResolvedValue({
      dayKey: DAY,
      items: [makeItem({ kpId: 'kp-1', title: '存货的初始计量', series: [] })],
    });
    renderPage();
    expect(await screen.findByText('暂无预测数据')).toBeInTheDocument();
    expect(screen.queryByTestId('forgetting-curve')).not.toBeInTheDocument();
  });

  it('有 marks 且落在 0..30 天内 → 曲线渲染标记，超出范围的丢弃', async () => {
    apiMock.getForgetting.mockResolvedValue({
      dayKey: DAY,
      items: [
        makeItem({
          kpId: 'kp-1',
          title: '存货的初始计量',
          marks: [
            { kind: 'fuzzy', at: '2026-12-28T09:00:00.000Z', eventId: 'ev-today' },
            { kind: 'forgot', at: '2026-01-01T09:00:00.000Z', eventId: 'ev-old' },
          ],
        }),
      ],
    });
    renderPage();
    await screen.findByTestId('forgetting-curve');
    // 今天标记 → day 0；旧标记超出 30 天被丢弃
    expect(screen.getByTestId('curve-mark-0')).toBeInTheDocument();
    expect(screen.queryByTestId('curve-mark-1')).not.toBeInTheDocument();
  });
});
