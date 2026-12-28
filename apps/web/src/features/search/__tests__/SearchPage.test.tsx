import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgePointDTO, QuestionDTO } from '@accounting/contracts';

const { apiMock, contentMock } = vi.hoisted(() => ({
  apiMock: {
    logSearch: vi.fn(),
    getRecentSearches: vi.fn(),
    addToQueue: vi.fn(),
    getStatsQuestions: vi.fn(),
  },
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

import { SearchPage } from '../SearchPage';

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

function makeQuestion(partial: Partial<QuestionDTO> & { id: string }): QuestionDTO {
  return {
    subject: 'accounting',
    kpIds: ['kp-vat'],
    type: 'single',
    stem: '默认题干',
    options: [
      { key: 'A', text: '选项甲' },
      { key: 'B', text: '选项乙' },
    ],
    answer: ['A'],
    explanation: '',
    difficulty: 0.5,
    expectedSeconds: 60,
    examWeight: 0.5,
    examRefs: [],
    sources: [{ sourceId: 's1', locator: 'P1' }],
    confidence: {
      score: 0.8,
      dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
      level: 'verified',
      computedAt: '2026-12-01T00:00:00.000Z',
    },
    status: 'published',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

const SNAPSHOT = {
  manifest: { revision: 'r1' },
  subjects: [
    { id: 'accounting', title: '会计', order: 1, role: 'main' },
    { id: 'tax', title: '税法', order: 2, role: 'main' },
  ],
  kps: {
    'kp-vat': makeKp({
      id: 'kp-vat',
      subject: 'tax',
      title: '增值税的计税方法',
      summary: '一般计税与简易计税',
      tags: ['增值税'],
      chapterId: 'ch-vat',
    }),
    'kp-inventory': makeKp({ id: 'kp-inventory', title: '存货的初始计量', summary: '采购成本与加工成本' }),
  },
  questions: {
    'q-vat-1': makeQuestion({ id: 'q-vat-1', subject: 'tax', kpIds: ['kp-vat'], stem: '关于增值税一般计税方法，下列说法正确的是（ ）' }),
    'q-inv-1': makeQuestion({ id: 'q-inv-1', kpIds: ['kp-inventory'], stem: '下列各项中，应计入存货成本的是（ ）' }),
  },
  indexes: {},
  synonyms: { version: 1, map: { 增值税: ['销项税'] } },
};

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <LocationProbe />
      <Routes>
        <Route path="/search" element={<SearchPage />} />
        <Route path="/" element={<div data-testid="home-route" />} />
        <Route path="/subjects/:subjectId" element={<div data-testid="subject-route" />} />
        <Route path="/login" element={<div data-testid="login-route" />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiMock.logSearch.mockReset().mockResolvedValue(undefined);
  apiMock.getRecentSearches.mockReset().mockResolvedValue([]);
  apiMock.addToQueue.mockReset().mockResolvedValue(undefined);
  apiMock.getStatsQuestions.mockReset().mockResolvedValue([]);
  contentMock.state = { status: 'ready', snapshot: SNAPSHOT, error: null };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SearchPage：无 q 显示最近搜索', () => {
  it('拉取最近搜索并展示次数，点击后跳到 ?q=', async () => {
    const user = userEvent.setup();
    apiMock.getRecentSearches.mockResolvedValue([
      { query: '增值税', count: 3, lastAt: '2026-12-27T00:00:00.000Z' },
      { query: '存货', count: 1, lastAt: '2026-12-26T00:00:00.000Z' },
    ]);
    renderAt('/search');
    expect(screen.getByTestId('search-recent')).toBeInTheDocument();
    const items = await screen.findAllByTestId('search-recent-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('增值税');
    expect(items[0]).toHaveTextContent('×3');
    expect(screen.queryByTestId('search-kps')).toBeNull();
    // 无 q 不上报搜索
    expect(apiMock.logSearch).not.toHaveBeenCalled();

    await user.click(items[0]);
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/search?q=%E5%A2%9E%E5%80%BC%E7%A8%8E');
  });

  it('最近搜索为空时显示空态', async () => {
    renderAt('/search');
    expect(await screen.findByTestId('search-recent-empty')).toHaveTextContent('还没有搜索记录');
  });
});

describe('SearchPage：?q= 检索结果', () => {
  it('分「知识点 / 题目」两组展示并高亮命中词，同时上报搜索日志', async () => {
    renderAt('/search?q=' + encodeURIComponent('增值税'));
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    const kpItems = screen.getAllByTestId('search-kp-item');
    expect(kpItems).toHaveLength(1);
    expect(kpItems[0]).toHaveTextContent('增值税的计税方法');
    expect(kpItems[0]).toHaveTextContent('税法');
    // 高亮 mark
    expect(kpItems[0].querySelector('mark')?.textContent).toBe('增值税');
    // 知识点链接带上学科与 kp 锚点
    expect(kpItems[0].getAttribute('href')).toBe('/subjects/tax?kp=kp-vat#chapter-ch-vat');

    const qItems = screen.getAllByTestId('search-question-item');
    expect(qItems).toHaveLength(1);
    expect(qItems[0]).toHaveTextContent('关于增值税一般计税方法');

    // 搜索上报（SearchPage 自身，location.state 未标记时）
    await waitFor(() => expect(apiMock.logSearch).toHaveBeenCalledWith('增值税'));
    // 有 q 时不展示最近搜索
    expect(screen.queryByTestId('search-recent')).toBeNull();
  });

  it('同义词可命中（销项税 → 增值税）', async () => {
    renderAt('/search?q=' + encodeURIComponent('销项税'));
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    expect(screen.getAllByTestId('search-kp-item')[0]).toHaveTextContent('增值税的计税方法');
  });

  it('题目「加入今日」调用 addToQueue(origin=search)，成功后显示已加入与去今日链接', async () => {
    const user = userEvent.setup();
    renderAt('/search?q=' + encodeURIComponent('增值税'));
    const addBtn = await screen.findByTestId('search-add-q-vat-1');
    await user.click(addBtn);
    await waitFor(() =>
      expect(apiMock.addToQueue).toHaveBeenCalledWith({ questionId: 'q-vat-1', origin: 'search' }),
    );
    expect(await screen.findByTestId('search-added-tag')).toHaveTextContent('已加入');
    expect(screen.getByTestId('search-go-today')).toHaveAttribute('href', '/');
    expect(screen.queryByTestId('search-add-q-vat-1')).toBeNull();
  });

  it('加入失败不标记已加入，按钮恢复可点', async () => {
    const user = userEvent.setup();
    apiMock.addToQueue.mockRejectedValueOnce(new Error('boom'));
    renderAt('/search?q=' + encodeURIComponent('增值税'));
    const addBtn = await screen.findByTestId('search-add-q-vat-1');
    await user.click(addBtn);
    await waitFor(() => expect(apiMock.addToQueue).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('search-added-tag')).toBeNull();
    expect(screen.getByTestId('search-add-q-vat-1')).not.toBeDisabled();
  });

  it('无命中显示空态文案', async () => {
    renderAt('/search?q=' + encodeURIComponent('完全不存在的关键词xyz'));
    expect(await screen.findByTestId('search-empty')).toHaveTextContent('没有找到与「完全不存在的关键词xyz」相关的内容');
  });

  it('内容加载失败时显示 ErrorState（带重试）', async () => {
    contentMock.state = { status: 'error', snapshot: null, error: '内容仓库不可达' };
    renderAt('/search?q=' + encodeURIComponent('增值税'));
    const err = await screen.findByTestId('search-content-error');
    expect(err).toHaveTextContent('内容加载失败');
    expect(err).toHaveTextContent('内容仓库不可达');
  });

  it('表单提交空值回到 /search，提交新词更新 ?q=', async () => {
    const user = userEvent.setup();
    renderAt('/search');
    const input = screen.getByTestId('search-input');
    await user.type(input, '存货');
    await user.click(screen.getByTestId('search-submit'));
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/search?q=%E5%AD%98%E8%B4%A7');
    expect(screen.getAllByTestId('search-kp-item')[0]).toHaveTextContent('存货的初始计量');
  });
});

describe('SearchPage：v2 别名命中与 CPA 内置同义词（docs/08 §5.5）', () => {
  it('「借贷记账法」必命中：标题不含该词、只有 aliases 含该词的 KP 被搜到并显示别名提示', async () => {
    contentMock.state = {
      status: 'ready',
      error: null,
      snapshot: {
        ...SNAPSHOT,
        kps: {
          ...SNAPSHOT.kps,
          'kp-jd': makeKp({
            id: 'kp-jd',
            title: '复式记账原理',
            aliases: ['借贷记账法', '借贷记账'],
            summary: '记账规则与账户结构',
            chapterId: 'ch-jd',
          }),
        },
      },
    };
    renderAt('/search?q=' + encodeURIComponent('借贷记账法'));
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    const kpItems = screen.getAllByTestId('search-kp-item');
    expect(kpItems).toHaveLength(1);
    expect(kpItems[0]).toHaveTextContent('复式记账原理');
    const hint = screen.getByTestId('search-kp-alias');
    expect(hint).toHaveTextContent('别名：借贷记账法');
    expect(hint.querySelector('mark')?.textContent).toBe('借贷记账法');
    expect(kpItems[0].getAttribute('href')).toBe('/subjects/accounting?kp=kp-jd#chapter-ch-jd');
  });

  it('内置 CPA 同义词补缺：内容仓库 synonyms 为空时，「复式记账」仍能命中「借贷记账法」', async () => {
    contentMock.state = {
      status: 'ready',
      error: null,
      snapshot: {
        ...SNAPSHOT,
        synonyms: { version: 1, map: {} },
        kps: {
          'kp-jd': makeKp({ id: 'kp-jd', title: '借贷记账法', summary: '有借必有贷，借贷必相等', chapterId: 'ch-jd' }),
        },
        questions: {},
      },
    };
    renderAt('/search?q=' + encodeURIComponent('复式记账'));
    expect(await screen.findByTestId('search-kps')).toBeInTheDocument();
    const kpItems = screen.getAllByTestId('search-kp-item');
    expect(kpItems).toHaveLength(1);
    expect(kpItems[0]).toHaveTextContent('借贷记账法');
    // 别名提示只对 KP.aliases 生效：此处未声明别名，不显示别名提示
    expect(screen.queryByTestId('search-kp-alias')).toBeNull();
  });
});
