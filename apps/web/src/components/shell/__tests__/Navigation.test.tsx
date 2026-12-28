import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { contentMock } = vi.hoisted(() => ({
  contentMock: {
    state: {
      status: 'ready' as string,
      snapshot: null as null | Record<string, unknown>,
      error: null as string | null,
      reload: vi.fn(),
      refresh: vi.fn(),
      isStale: false,
      isRefreshing: false,
    },
  },
}));

vi.mock('../../../lib/content', () => ({
  useContent: () => contentMock.state,
}));

import { LeftSidebar } from '../LeftSidebar';
import { MobileTabBar } from '../MobileTabBar';

function makeSnapshot() {
  return {
    manifest: { version: 1, files: [] },
    subjects: [
      { id: 'accounting', title: '会计', order: 1, role: 'subject' },
      { id: 'audit', title: '审计', order: 2, role: 'subject' },
    ],
    indexes: {},
    kps: {},
    questions: {},
    synonyms: { version: 1, map: {} },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  contentMock.state = {
    status: 'ready',
    snapshot: makeSnapshot(),
    error: null,
    reload: vi.fn(),
    refresh: vi.fn(),
    isStale: false,
    isRefreshing: false,
  };
});

afterEach(() => {
  cleanup();
});

function renderWithRouter(ui: React.ReactNode, initial: string) {
  return render(<MemoryRouter initialEntries={[initial]}>{ui}</MemoryRouter>);
}

describe('MobileTabBar（08 §5.1）：手机底部 5 tab', () => {
  it('顺序为 今日 / 学科 / 复盘 / 综合素质 / 搜索，且链接指向正确路由', () => {
    renderWithRouter(<MobileTabBar />, '/');
    const bar = screen.getByTestId('mobile-tabbar');
    const links = within(bar).getAllByRole('link');
    expect(links.map((a) => a.textContent?.trim())).toEqual(['今日', '学科', '复盘', '综合素质', '搜索']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/subjects',
      '/insights',
      '/subjects/comprehensive',
      '/search',
    ]);
  });

  it.each([
    ['/', 'today'],
    ['/subjects/accounting', 'subjects'],
    ['/insights', 'insights'],
    ['/subjects/comprehensive', 'comprehensive'],
    ['/search', 'search'],
  ])('路由 %s 时只有 tabbar-%s 处于 aria-current=page', (path, activeKey) => {
    renderWithRouter(<MobileTabBar />, path);
    const bar = screen.getByTestId('mobile-tabbar');
    const current = within(bar)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('data-testid', `tabbar-${activeKey}`);
  });
});

describe('LeftSidebar 工具区：复盘 / 费曼 / 专业', () => {
  it('工具区 3 个入口按 复盘→费曼→专业 排列，href 正确', () => {
    renderWithRouter(<LeftSidebar />, '/');
    const tools = screen.getByTestId('sidebar-tools');
    const links = within(tools).getAllByRole('link');
    expect(links.map((a) => a.textContent?.trim())).toEqual(['复盘', '费曼', '专业']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/insights', '/feynman', '/kb']);
  });

  it.each([
    ['/insights', 'insights'],
    ['/insights?kp=kp-1', 'insights'],
    ['/feynman?kp=kp-1', 'feynman'],
    ['/kb', 'kb'],
  ])('位于 %s 时对应工具链接 aria-current=page', (path, key) => {
    renderWithRouter(<LeftSidebar />, path);
    const tools = screen.getByTestId('sidebar-tools');
    const current = within(tools)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('data-testid', `sidebar-tool-${key}`);
  });

  it('内容库加载失败（无 snapshot）时：学科列表显示错误态，但工具区仍然可见可点', () => {
    contentMock.state = {
      status: 'error',
      snapshot: null,
      error: '内容仓库不可达',
      reload: vi.fn(),
      refresh: vi.fn(),
      isStale: false,
      isRefreshing: false,
    };
    renderWithRouter(<LeftSidebar />, '/insights');
    expect(screen.getByText('内容加载失败')).toBeInTheDocument();
    const tools = screen.getByTestId('sidebar-tools');
    expect(within(tools).getAllByRole('link')).toHaveLength(3);
    expect(within(tools).getByTestId('sidebar-tool-insights')).toHaveAttribute('aria-current', 'page');
    // 无 snapshot 时不渲染第二章节目录
    expect(screen.queryByTestId('sidebar-secondary')).not.toBeInTheDocument();
  });

  it('学科列表仍是双层结构的第一层；工具区与学科同级渲染', () => {
    renderWithRouter(<LeftSidebar />, '/subjects/accounting');
    const subjectNav = screen.getByRole('navigation', { name: '学科列表' });
    expect(within(subjectNav).getByText('会计')).toBeInTheDocument();
    expect(within(subjectNav).getByText('审计')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-secondary')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-tools')).toBeInTheDocument();
  });
});
