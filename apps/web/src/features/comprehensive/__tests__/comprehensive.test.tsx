import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ComprehensivePage, ComprehensiveShell } from '..';
import {
  createDemoSeed,
  createEmptySeed,
  createEmptySnapshot,
  createMockApi,
  createMockContentState,
  createMockSnapshot,
  mockContentState,
} from '../mock';
import { collectRealityAnchors, getComprehensiveKps } from '../transforms';

const TAB_LABELS = ['星系总览', '学习路线', '现实锚点', '记忆雷达', '任务台', '复盘周报', '图鉴'];

function renderShell(options: {
  empty?: boolean;
  forceList?: boolean;
  detectWebGL?: () => boolean;
  isLowEnd?: () => boolean;
  onListModeChange?: (listMode: boolean) => void;
  onTabChange?: (tab: string) => void;
} = {}) {
  const api = createMockApi(options.empty ? createEmptySeed() : createDemoSeed());
  const content = createMockContentState(options.empty ? createEmptySnapshot() : createMockSnapshot());
  return render(
    <ComprehensiveShell
      content={content}
      api={api}
      forceList={options.forceList}
      detectWebGL={options.detectWebGL}
      isLowEnd={options.isLowEnd}
      onListModeChange={options.onListModeChange}
      onTabChange={options.onTabChange}
    />,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderPage(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/subjects/comprehensive"
          element={
            <>
              <ComprehensivePage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('综合素质：7 个 tab', () => {
  it('渲染 7 个 tab，默认选中星系总览，且每个 tab 都能切到对应真实数据视图', async () => {
    renderShell();

    const tablist = screen.getByRole('tablist', { name: '综合素质视图' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(TAB_LABELS);
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-controls', 'comprehensive-panel');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'comprehensive-panel');
    expect(screen.getByTestId('panel-overview')).toBeInTheDocument();
    // mock 模式提示不能出现在直接注入内容的 Shell 上
    expect(screen.queryByTestId('mock-note')).not.toBeInTheDocument();

    // —— 星系总览：节点统计 + 图钉数据 + 2D 兜底（jsdom 无 WebGL）
    expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', '2d');
    expect(await screen.findByText('KP 图钉 2 · 题目图钉 1')).toBeInTheDocument();
    expect(screen.getByText('节点 8 个')).toBeInTheDocument();
    const overviewPanel = screen.getByTestId('panel-overview');
    expect(within(overviewPanel).getByText('章节')).toBeInTheDocument();
    expect(within(overviewPanel).getByText('现实锚点')).toBeInTheDocument();

    // —— 学习路线
    fireEvent.click(screen.getByRole('tab', { name: '学习路线' }));
    expect(screen.getByTestId('panel-route')).toBeInTheDocument();
    const chapters = screen.getByTestId('route-chapters');
    expect(within(chapters).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(chapters).getByText('1. 基础认知')).toBeInTheDocument();
    expect(within(chapters).getByText('2. 思维方法')).toBeInTheDocument();
    expect(within(chapters).getByText('3. 职业素养')).toBeInTheDocument();
    const check = screen.getByTestId('route-check-kp.comprehensive.foundation.definition');
    expect(check).not.toBeChecked();
    fireEvent.click(check);
    expect(check).toBeChecked();
    expect(screen.getByText('本地勾选进度 13%（1/8）')).toBeInTheDocument();
    // 勾选持久化到 localStorage
    expect(localStorage.getItem('comprehensive:route:v1')).toContain('kp.comprehensive.foundation.definition');
    // 演示数据里没有综合素质 KP 的答题卡 → 已学/已掌握为 0
    expect(screen.getByText('已学 KP').closest('div')).toHaveTextContent('0');
    expect(screen.getByText('已掌握 KP').closest('div')).toHaveTextContent('0');
    // 图钉 KP 的「已钉选」徽章
    const pinnedRow = screen.getByTestId('route-kp-kp.comprehensive.foundation.ethics-basics');
    expect(within(pinnedRow).getByText('已钉选')).toBeInTheDocument();

    // —— 现实锚点
    fireEvent.click(screen.getByRole('tab', { name: '现实锚点' }));
    const anchors = screen.getByTestId('anchors-list');
    const expectedAnchors = collectRealityAnchors(getComprehensiveKps(createMockSnapshot()));
    expect(expectedAnchors.length).toBeGreaterThan(0);
    expect(within(anchors).getAllByRole('listitem').length).toBe(expectedAnchors.length);
    expect(within(anchors).getByText(expectedAnchors[0].title)).toBeInTheDocument();
    expect(screen.getByText('相关标签')).toBeInTheDocument();

    // —— 记忆雷达（数据异步）
    fireEvent.click(screen.getByRole('tab', { name: '记忆雷达' }));
    const radar = await screen.findByTestId('radar-svg');
    expect(radar).toHaveAttribute('role', 'img');
    expect(radar.getAttribute('aria-label')).toContain('记忆雷达图：本周正确率 79%（119/151） · 已练 6 题，覆盖 4/4 个学科');
    expect(within(radar).getByText('会计学')).toBeInTheDocument();
    expect(within(radar).getByText('税法')).toBeInTheDocument();
    expect(within(radar).getByText('经济法')).toBeInTheDocument();
    expect(within(radar).getByText('战略与风控')).toBeInTheDocument();
    expect(within(radar).getByTestId('radar-series-accuracy')).toBeInTheDocument();
    expect(within(radar).getByTestId('radar-series-coverage')).toBeInTheDocument();
    expect(within(radar).getByTestId('radar-series-practice')).toBeInTheDocument();
    // 同源数据表兜底
    const radarTable = screen.getByRole('table');
    expect(within(radarTable).getByText('雷达图数据表（与上图同源）')).toBeInTheDocument();
    expect(within(radarTable).getAllByRole('row').length).toBe(5); // 表头 + 4 学科
    // 口径说明
    expect(screen.getByText(/正确率 = 1 − Σwrong\/Σattempts/)).toBeInTheDocument();

    // —— 任务台
    fireEvent.click(screen.getByRole('tab', { name: '任务台' }));
    const queue = await screen.findByTestId('tasks-queue');
    expect(within(queue).getAllByRole('listitem').length).toBe(7);
    expect(screen.getByText('42/150')).toBeInTheDocument();
    expect(screen.getByText('今日待答')).toBeInTheDocument();
    expect(screen.getByText('连续学习')).toBeInTheDocument();
    expect(screen.getByText('5 天')).toBeInTheDocument();
    expect(screen.getByText('28%')).toBeInTheDocument(); // 42/150
    expect(within(queue).getAllByText('待答', { selector: 'span' }).length).toBe(2);

    // —— 复盘周报
    fireEvent.click(screen.getByRole('tab', { name: '复盘周报' }));
    const bars = await screen.findByTestId('weekly-bars');
    expect(within(bars).getAllByRole('listitem').length).toBe(7);
    expect(within(bars).getByTestId('bar-2026-12-28')).toHaveAttribute(
      'aria-label',
      '12/28：答 42 题，正确率 79%，学习 3 小时 36 分',
    );
    expect(within(bars).getByTestId('bar-2026-12-23')).toHaveAttribute(
      'aria-label',
      '12/23：无答题记录，学习 0 分钟',
    );
    const errorTable = screen.getByTestId('weekly-error-table');
    expect(within(errorTable).getAllByRole('row').length).toBe(5); // 表头 + 4 个易错 KP
    const mistakesTable = screen.getByTestId('weekly-mistakes-table');
    expect(within(mistakesTable).getAllByRole('row').length).toBe(4); // 表头 + 3 条错题
    expect(screen.getByText('151 题')).toBeInTheDocument();
    expect(screen.getAllByText('79%').length).toBeGreaterThanOrEqual(1);

    // —— 图鉴
    fireEvent.click(screen.getByRole('tab', { name: '图鉴' }));
    const badges = await screen.findByTestId('codex-badges');
    expect(within(badges).getAllByRole('listitem').length).toBe(5);
    expect(within(badges).getAllByText('已解锁').length).toBe(5);
    expect(within(screen.getByTestId('codex-mastered')).getAllByRole('listitem').length).toBe(2);
    expect(within(screen.getByTestId('codex-learned')).getAllByRole('listitem').length).toBe(4);
    expect(screen.getByText('5 枚已解锁')).toBeInTheDocument();

    // 切回星系总览
    fireEvent.click(screen.getByRole('tab', { name: '星系总览' }));
    expect(screen.getByTestId('panel-overview')).toBeInTheDocument();
  });

  it('键盘左右/Home/End 切换 tab 并移动焦点', () => {
    renderShell();
    const overview = screen.getByRole('tab', { name: '星系总览' });
    overview.focus();
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    const route = screen.getByRole('tab', { name: '学习路线' });
    expect(route).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(route);
    expect(route).toHaveAttribute('tabindex', '0');
    expect(overview).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(route, { key: 'End' });
    expect(screen.getByRole('tab', { name: '图鉴' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(screen.getByRole('tab', { name: '图鉴' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(screen.getByRole('tab', { name: '星系总览' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: '图鉴' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(screen.getByRole('tab', { name: '图鉴' }), { key: 'Home' });
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('综合素质：空态（不造假）', () => {
  it('空内容 + 空 API 数据时每个 tab 都显示 EmptyState，且 3D 球不渲染', async () => {
    renderShell({ empty: true });

    // 星系总览
    expect(screen.queryByTestId('knowledge-sphere')).not.toBeInTheDocument();
    expect(screen.getByTestId('overview-empty')).toHaveTextContent('暂无综合素质知识点');

    // 学习路线
    fireEvent.click(screen.getByRole('tab', { name: '学习路线' }));
    expect(screen.getByTestId('route-empty')).toBeInTheDocument();

    // 现实锚点
    fireEvent.click(screen.getByRole('tab', { name: '现实锚点' }));
    expect(screen.getByTestId('anchors-empty')).toBeInTheDocument();

    // 记忆雷达
    fireEvent.click(screen.getByRole('tab', { name: '记忆雷达' }));
    expect(await screen.findByTestId('radar-empty')).toHaveTextContent('暂无记忆数据');

    // 任务台
    fireEvent.click(screen.getByRole('tab', { name: '任务台' }));
    expect(await screen.findByTestId('tasks-empty')).toHaveTextContent('今日暂无任务数据');

    // 复盘周报
    fireEvent.click(screen.getByRole('tab', { name: '复盘周报' }));
    expect(await screen.findByTestId('weekly-empty')).toHaveTextContent('本周暂无学习记录');

    // 图鉴
    fireEvent.click(screen.getByRole('tab', { name: '图鉴' }));
    expect(await screen.findByTestId('codex-empty')).toHaveTextContent('图鉴尚未点亮');

    // 空数据时不得出现雷达图、徽章、队列等伪造内容
    expect(screen.queryByTestId('radar-svg')).not.toBeInTheDocument();
    expect(screen.queryByTestId('codex-badges')).not.toBeInTheDocument();
    expect(screen.queryByTestId('weekly-bars')).not.toBeInTheDocument();
  });
});

describe('综合素质：3D 降级与 2D 兜底', () => {
  it('无 WebGL（jsdom）→ 自动 2D，提示降级原因，点击节点可看详情', async () => {
    renderShell();

    const sphere = screen.getByTestId('knowledge-sphere');
    expect(sphere).toHaveAttribute('data-view', '2d');
    const notice = screen.getByTestId('sphere-notice');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent('当前环境不支持 WebGL 或设备性能较低，已自动切换为 2D 知识星图兜底。');
    expect(screen.getByTestId('sphere-2d')).toBeInTheDocument();
    expect(screen.queryByTestId('sphere-3d-wrap')).not.toBeInTheDocument();

    // 未选中节点时：详情为空态
    expect(screen.getByTestId('kp-detail-empty')).toBeInTheDocument();

    // 2D 列表展示全部 8 个 KP 节点，并可点开详情
    const definition = screen.getByTestId('kp-2d-kp.comprehensive.foundation.definition');
    expect(definition).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(definition);
    expect(definition).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByTestId('kp-detail');
    expect(detail).toHaveTextContent('会计信息使用者的决策需求');
    expect(detail).toHaveTextContent('理解投资者、债权人、监管者等使用者如何依赖会计信息做出决策。');
    expect(detail).toHaveTextContent('基础认知');
    expect(screen.getByTestId('kp-sources')).toHaveTextContent('综合素质 考纲');
    // 该 KP 未被钉选：详情里不显示「已钉选」，已钉标记只出现在对应的 2D 节点上
    expect(within(detail).queryByText('已钉选')).not.toBeInTheDocument();

    // 已钉选的 KP 在 2D 节点上带「已钉选」标记
    await waitFor(() => {
      expect(
        within(screen.getByTestId('kp-2d-kp.comprehensive.foundation.ethics-basics')).getByText('已钉选'),
      ).toBeInTheDocument();
    });

    // 已钉选的 KP（ethics-basics）：节点与详情都带「已钉选」标记
    fireEvent.click(screen.getByTestId('kp-2d-kp.comprehensive.foundation.ethics-basics'));
    expect(screen.getByTestId('kp-detail')).toHaveTextContent('职业道德基本原则');
    expect(within(screen.getByTestId('kp-detail')).getByText('已钉选')).toBeInTheDocument();

    // 2D 迷你关系图（桌面）：节点可点击，详情随之更新（thinking.logic 另有 review 状态的题）
    const graphNode = screen.getByTestId('kp-graph-node-kp.comprehensive.thinking.logic');
    fireEvent.click(graphNode);
    expect(screen.getByTestId('kp-detail')).toHaveTextContent('逻辑推理与论证结构');

    // 再切回其它节点，详情随选中项更新
    fireEvent.click(definition);
    expect(screen.getByTestId('kp-detail')).toHaveTextContent('会计信息使用者的决策需求');
  });

  it('支持 ?mode=list / forceList：直接列表模式，不提示降级', () => {
    const onListModeChange = () => undefined;
    renderShell({ forceList: true, onListModeChange });
    const sphere = screen.getByTestId('knowledge-sphere');
    expect(sphere).toHaveAttribute('data-view', 'list');
    expect(screen.getByText('知识星图（列表模式）')).toBeInTheDocument();
    expect(screen.queryByTestId('sphere-notice')).not.toBeInTheDocument();
    // 列表模式仍可看详情
    fireEvent.click(screen.getByTestId('kp-2d-kp.comprehensive.career.learning'));
    expect(screen.getByTestId('kp-detail')).toBeInTheDocument();
  });

  it('设备支持 WebGL 但用户切到 2D 列表：不加载 3D 场景，且回调通知', () => {
    const calls: boolean[] = [];
    renderShell({
      detectWebGL: () => true,
      isLowEnd: () => false,
      onListModeChange: (value) => calls.push(value),
    });
    // 初始为 3D 分支（懒加载），无降级提示；切到列表后 data-view=list
    fireEvent.click(screen.getByTestId('sphere-mode-list'));
    expect(calls).toEqual([true]);
    expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', 'list');
    expect(screen.getByText('知识星图（列表模式）')).toBeInTheDocument();
    // 切回 3D 之前再点一次列表（保持列表）
    expect(screen.getByTestId('sphere-mode-list')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('sphere-mode-3d')).toHaveAttribute('aria-pressed', 'false');
  });

  it('低端设备（isLowEnd=true）→ 自动 2D 兜底', () => {
    renderShell({ detectWebGL: () => true, isLowEnd: () => true });
    expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', '2d');
    expect(screen.getByTestId('sphere-notice')).toBeInTheDocument();
    expect(screen.getByTestId('sphere-2d')).toBeInTheDocument();
  });
});

describe('综合素质：ComprehensivePage 路由/URL 接线', () => {
  it('?mock=1 使用 mock 种子并显示演示数据提示；?tab= 决定初始 tab', async () => {
    renderPage('/subjects/comprehensive?mock=1&tab=weekly');
    expect(screen.getByTestId('mock-note')).toHaveTextContent('演示数据（?mock=1）');
    expect(screen.getByRole('tab', { name: '复盘周报' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('weekly-bars')).toBeInTheDocument();
    expect(screen.getByTestId('location-search')).toHaveTextContent('mock=1&tab=weekly');
  });

  it('点击 tab 会把 ?tab= 写回 URL；切换 2D 列表会写入 ?mode=list', async () => {
    renderPage('/subjects/comprehensive?mock=1');
    // 默认 overview
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: '记忆雷达' }));
    expect(await screen.findByTestId('radar-svg')).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).toContain('tab=radar');
    expect(screen.getByTestId('location-search').textContent).toContain('mock=1');

    // 回到总览，点「2D 列表」→ URL mode=list，视图切到列表
    fireEvent.click(screen.getByRole('tab', { name: '星系总览' }));
    expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', '2d');
    fireEvent.click(screen.getByTestId('sphere-mode-list'));
    await waitFor(() => {
      expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', 'list');
    });
    expect(screen.getByTestId('location-search').textContent).toContain('mode=list');
    expect(screen.getByText('知识星图（列表模式）')).toBeInTheDocument();
  });

  it('?mode=list 直接进入列表模式；?tab= 非法时回退到 #hash，再回退 overview', () => {
    renderPage('/subjects/comprehensive?mock=1&mode=list');
    expect(screen.getByTestId('knowledge-sphere')).toHaveAttribute('data-view', 'list');
    expect(screen.getByText('知识星图（列表模式）')).toBeInTheDocument();
    cleanup();

    renderPage('/subjects/comprehensive?mock=1&tab=bogus#codex');
    expect(screen.getByRole('tab', { name: '图鉴' })).toHaveAttribute('aria-selected', 'true');
    cleanup();

    renderPage('/subjects/comprehensive?mock=1&tab=bogus');
    expect(screen.getByRole('tab', { name: '星系总览' })).toHaveAttribute('aria-selected', 'true');
  });
});
