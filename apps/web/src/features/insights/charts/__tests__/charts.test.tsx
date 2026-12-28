import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  EDGE_TYPE_META,
  ForgettingCurveChart,
  RelationGraph,
  buildDayTicks,
  layoutRelationGraph,
  normalizeCurveSeries,
  retentionAtDay,
  truncateGraphText,
  type CurvePoint,
  type GraphEdge,
  type GraphNode,
} from '../index';

afterEach(() => {
  cleanup();
});

/** 颜色守卫：SVG 内所有 fill/stroke 只能是 none/transparent/currentColor 或 var(--c-*)；禁止硬编码颜色。 */
function expectOnlyCssVarColors(svg: Element): void {
  const allowed = new Set(['none', 'transparent', 'currentColor']);
  const elements = Array.from(svg.querySelectorAll('*'));
  expect(elements.length).toBeGreaterThan(0);
  for (const el of elements) {
    for (const attr of ['fill', 'stroke'] as const) {
      const value = el.getAttribute(attr);
      if (value === null || allowed.has(value)) continue;
      expect(value, `${el.tagName} ${attr}`).toMatch(/^var\(--c-[a-z0-9-]+\)$/);
    }
  }
}

const curveSeries: CurvePoint[] = [
  { day: 0, retention: 1 },
  { day: 1, retention: 0.9 },
  { day: 7, retention: 0.62 },
  { day: 30, retention: 0.3 },
];

const graphNodes: GraphNode[] = [
  { kpId: 'kp.a1', title: '会计一', subject: '会计学', learned: true, retrievability: 0.9 },
  { kpId: 'kp.a2', title: '会计二', subject: '会计学', learned: false },
  { kpId: 'kp.t1', title: '税法一', subject: '税法', learned: true, retrievability: 0.3 },
];

const graphEdges: GraphEdge[] = [
  { from: 'kp.a1', to: 'kp.a2', type: 'prerequisite' },
  { from: 'kp.a1', to: 'kp.t1', type: 'related' },
  { from: 'kp.a2', to: 'kp.missing', type: 'related' },
  { from: 'kp.a1', to: 'kp.a1', type: 'other' },
];

describe('ForgettingCurveChart', () => {
  it('空数据渲染空态且不渲染 SVG', () => {
    render(<ForgettingCurveChart series={[]} />);
    const empty = screen.getByTestId('forgetting-empty');
    expect(empty).toBeInTheDocument();
    expect(empty).toHaveAttribute('role', 'status');
    expect(screen.getByText('暂无遗忘曲线数据')).toBeInTheDocument();
    expect(screen.queryByTestId('forgetting-curve')).toBeNull();
  });

  it('空态标题可覆盖', () => {
    render(<ForgettingCurveChart series={[]} emptyText="还没有学习记录" />);
    expect(screen.getByText('还没有学习记录')).toBeInTheDocument();
  });

  it('渲染坐标轴、刻度、今日线、标记线、数据点、高亮与无障碍名称', () => {
    render(
      <ForgettingCurveChart
        series={curveSeries}
        marks={[
          { day: 7, kind: 'review' },
          { day: 30, kind: 'exam' },
        ]}
        highlightDays={[1]}
      />,
    );
    const svg = screen.getByTestId('forgetting-curve');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('viewBox', '0 0 640 260');
    expect(svg.getAttribute('aria-label')).toContain('遗忘曲线');
    expect(svg.getAttribute('aria-label')).toContain('4 个数据点');
    expect(svg.querySelector('title')?.textContent).toContain('遗忘曲线');
    expect(svg.querySelector('desc')?.textContent).toContain('0–30 天');

    // 坐标轴与刻度
    expect(screen.getByTestId('curve-axis')).toBeInTheDocument();
    expect(screen.getByTestId('curve-grid-x-7')).toBeInTheDocument();
    expect(screen.getByTestId('curve-grid-x-30')).toBeInTheDocument();
    expect(screen.getByTestId('curve-grid-y-100')).toBeInTheDocument();
    expect(screen.getByTestId('curve-grid-y-0')).toBeInTheDocument();
    expect(screen.getByText('7 天')).toBeInTheDocument();
    expect(screen.getByText('30 天')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();

    // 今日线、标记、点、高亮
    expect(screen.getByTestId('today-line')).toBeInTheDocument();
    expect(screen.getByTestId('curve-mark-7')).toBeInTheDocument();
    expect(screen.getByTestId('curve-mark-30')).toBeInTheDocument();
    expect(screen.getByText('7 天 · review')).toBeInTheDocument();
    expect(screen.getByText('30 天 · exam')).toBeInTheDocument();
    expect(screen.getByTestId('curve-point-7')).toBeInTheDocument();
    expect(screen.getByTestId('curve-point-0')).toBeInTheDocument();
    expect(screen.getByTestId('curve-highlight-1')).toBeInTheDocument();

    const line = screen.getByTestId('curve-line');
    expect(line.tagName.toLowerCase()).toBe('polyline');
    expect(line.getAttribute('points')?.split(' ')).toHaveLength(4);
    expect(screen.getByTestId('curve-area')).toBeInTheDocument();

    const legend = screen.getByTestId('forgetting-legend');
    expect(within(legend).getByText('保持率曲线')).toBeInTheDocument();
    expect(within(legend).getByText('高亮日')).toBeInTheDocument();

    expectOnlyCssVarColors(svg);
  });

  it('没有 day=0 标记时显示「今日」标签；有 day=0 标记时合并显示不再重复', () => {
    const { unmount } = render(<ForgettingCurveChart series={curveSeries} />);
    expect(screen.getByTestId('today-label')).toBeInTheDocument();
    unmount();

    render(<ForgettingCurveChart series={curveSeries} marks={[{ day: 0, kind: 'today' }]} />);
    expect(screen.queryByTestId('today-label')).toBeNull();
    expect(screen.getByText('今日 · today')).toBeInTheDocument();
  });

  it('height 覆盖 viewBox 高度，宽度固定为容器回退值 640', () => {
    render(<ForgettingCurveChart series={curveSeries} height={320} />);
    expect(screen.getByTestId('forgetting-curve')).toHaveAttribute('viewBox', '0 0 640 320');
  });

  it('highlightDays 即使没有对应数据点也会插值绘制；超出 maxDay 的忽略', () => {
    render(<ForgettingCurveChart series={curveSeries} highlightDays={[3, 999]} />);
    expect(screen.getByTestId('curve-highlight-3')).toBeInTheDocument();
    expect(screen.queryByTestId('curve-highlight-999')).toBeNull();
    // day=3 介于 day=1(0.9) 与 day=7(0.62) 之间：0.9 + (0.62-0.9)*(2/6) = 0.8067 → 81%
    expect(screen.getByTestId('curve-highlight-3').querySelector('title')?.textContent).toContain('81%');
  });

  it('showLegend=false 不渲染图例', () => {
    render(<ForgettingCurveChart series={curveSeries} showLegend={false} />);
    expect(screen.queryByTestId('forgetting-legend')).toBeNull();
  });

  it('数据纯函数：归一化、刻度、插值', () => {
    const normalized = normalizeCurveSeries([
      { day: 2, retention: 1.4 },
      { day: 0, retention: 0.8 },
      { day: 2, retention: 0.5 },
      { day: -3, retention: 0.2 },
      { day: Number.NaN, retention: 0.1 },
      { day: 4, retention: Number.POSITIVE_INFINITY },
    ]);
    // day=-3 归一为 0，与先前的 day=0 冲突 → 保留后者 0.2；day=2 保留后者 0.5；NaN/Infinity 被过滤
    expect(normalized).toEqual([
      { day: 0, retention: 0.2 },
      { day: 2, retention: 0.5 },
    ]);

    expect(buildDayTicks(30)).toEqual([0, 7, 14, 21, 30]);
    expect(buildDayTicks(45)).toEqual([0, 7, 14, 21, 28, 35, 42, 45]);
    expect(buildDayTicks(10)).toEqual([0, 7, 14, 21, 30]);

    const sparse: CurvePoint[] = [
      { day: 0, retention: 1 },
      { day: 10, retention: 0.5 },
    ];
    expect(retentionAtDay(sparse, 4)).toBeCloseTo(0.8, 5);
    expect(retentionAtDay(sparse, -1)).toBe(1);
    expect(retentionAtDay(sparse, 99)).toBe(0.5);
    expect(retentionAtDay([], 3)).toBeNull();
  });
});

describe('RelationGraph', () => {
  it('空数据渲染空态且不渲染 SVG', () => {
    render(<RelationGraph nodes={[]} edges={[]} />);
    const empty = screen.getByTestId('relation-empty');
    expect(empty).toBeInTheDocument();
    expect(empty).toHaveAttribute('role', 'status');
    expect(screen.getByText('暂无关联图谱数据')).toBeInTheDocument();
    expect(screen.queryByTestId('relation-graph')).toBeNull();
  });

  it('渲染节点、已学/未学/retrievability 环、合法边与图例', () => {
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} />);
    const svg = screen.getByTestId('relation-graph');
    expect(svg).toHaveAttribute('role', 'group');
    expect(svg).toHaveAttribute('aria-label', '知识点关联图谱');
    expect(svg).toHaveAttribute('viewBox', '0 0 640 420');

    expect(screen.getByTestId('relation-summary')).toHaveTextContent('共 3 个知识点 · 2 条关联 · 已学 2 个');

    const a1 = screen.getByTestId('relation-node-kp.a1');
    expect(a1).toHaveAttribute('role', 'button');
    expect(a1).toHaveAttribute('aria-label', '知识点：会计一（会计学）· 已学 · 可提取性 90%');
    expect(a1).toHaveAttribute('data-learned', 'true');
    expect(a1).toHaveAttribute('data-retrievability', '0.9');
    expect(a1).toHaveAttribute('aria-pressed', 'false');

    const a2 = screen.getByTestId('relation-node-kp.a2');
    expect(a2).toHaveAttribute('data-learned', 'false');
    expect(a2).not.toHaveAttribute('data-retrievability');

    expect(screen.getByTestId('relation-ring-kp.a1')).toHaveAttribute('stroke', 'var(--c-success)');
    // R=0.3 < 0.4 → danger 环
    expect(screen.getByTestId('relation-ring-kp.t1')).toHaveAttribute('stroke', 'var(--c-danger)');
    expect(screen.queryByTestId('relation-ring-kp.a2')).toBeNull();

    // 合法边：a1→a2（先修，实线 info 色）、a1→t1（关联，虚线 muted 色）
    const pre = screen.getByTestId('relation-edge-kp.a1-kp.a2-prerequisite');
    expect(pre).toHaveAttribute('stroke', 'var(--c-info)');
    expect(pre).not.toHaveAttribute('stroke-dasharray');
    const rel = screen.getByTestId('relation-edge-kp.a1-kp.t1-related');
    expect(rel).toHaveAttribute('stroke', 'var(--c-text-muted)');
    expect(rel).toHaveAttribute('stroke-dasharray', EDGE_TYPE_META.related.dash ?? '');

    // 悬空端点与自环被忽略
    expect(screen.queryByTestId('relation-edge-kp.a2-kp.missing-related')).toBeNull();
    expect(svg.querySelectorAll('line[data-edge-type]')).toHaveLength(2);

    const legend = screen.getByTestId('relation-legend');
    for (const label of ['已学', '未学', '可提取性环（R）', '先修', '关联', '易混', '其它']) {
      expect(within(legend).getByText(label)).toBeInTheDocument();
    }

    expectOnlyCssVarColors(svg);
  });

  it('组标签按学科字符序排序并带节点数', () => {
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} />);
    expect(screen.getByTestId('relation-group-会计学')).toHaveTextContent('会计学（2）');
    expect(screen.getByTestId('relation-group-税法')).toHaveTextContent('税法（1）');
  });

  it('layoutRelationGraph 确定性：与输入顺序无关，组内按 kpId 排序', () => {
    const layoutA = layoutRelationGraph(graphNodes, 640, 420);
    const layoutB = layoutRelationGraph([...graphNodes].reverse(), 640, 420);
    expect(layoutA).toEqual(layoutB);
    expect(layoutA.groups.map((g) => g.subject)).toEqual(['会计学', '税法']);
    expect(layoutA.nodes.map((n) => n.kpId)).toEqual(['kp.a1', 'kp.a2', 'kp.t1']);
    expect(layoutA.width).toBe(640);
    expect(layoutA.height).toBe(420);
    for (const node of layoutA.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x).toBeLessThanOrEqual(640);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeLessThanOrEqual(420);
    }
    // 重复 kpId 去重、空 kpId 忽略
    const deduped = layoutRelationGraph([...graphNodes, graphNodes[0]!, { kpId: '', title: '', subject: '' }], 640, 420);
    expect(deduped.nodes).toHaveLength(3);
  });

  it('点击节点触发 onSelect 并切换选中态（非受控）', () => {
    const onSelect = vi.fn();
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} onSelect={onSelect} />);
    const a1 = screen.getByTestId('relation-node-kp.a1');
    const t1 = screen.getByTestId('relation-node-kp.t1');

    fireEvent.click(a1);
    expect(onSelect).toHaveBeenCalledWith('kp.a1');
    expect(a1).toHaveAttribute('aria-pressed', 'true');
    expect(a1).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('relation-selected-kp.a1')).toBeInTheDocument();
    expect(t1).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(t1);
    expect(onSelect).toHaveBeenLastCalledWith('kp.t1');
    expect(t1).toHaveAttribute('aria-pressed', 'true');
    expect(a1).toHaveAttribute('aria-pressed', 'false');
  });

  it('受控 selectedKpId 由父组件决定选中态', () => {
    const onSelect = vi.fn();
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} onSelect={onSelect} selectedKpId="kp.t1" />);
    const a1 = screen.getByTestId('relation-node-kp.a1');
    const t1 = screen.getByTestId('relation-node-kp.t1');
    expect(t1).toHaveAttribute('aria-pressed', 'true');
    expect(a1).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(a1);
    expect(onSelect).toHaveBeenCalledWith('kp.a1');
    // 受控：选中态不随点击变化
    expect(t1).toHaveAttribute('aria-pressed', 'true');
    expect(a1).toHaveAttribute('aria-pressed', 'false');
  });

  it('键盘：Enter/Space 选择，方向键移动焦点（roving tabindex），Home/End 跳首尾', () => {
    const onSelect = vi.fn();
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} onSelect={onSelect} />);
    const a1 = screen.getByTestId('relation-node-kp.a1');
    const a2 = screen.getByTestId('relation-node-kp.a2');
    const t1 = screen.getByTestId('relation-node-kp.t1');

    // 初始只有布局顺序第一个节点可 Tab 进入
    expect(a1).toHaveAttribute('tabindex', '0');
    expect(a2).toHaveAttribute('tabindex', '-1');
    expect(t1).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(a1, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('kp.a1');
    fireEvent.keyDown(a1, { key: ' ' });
    expect(onSelect).toHaveBeenLastCalledWith('kp.a1');
    expect(onSelect).toHaveBeenCalledTimes(2);

    // ArrowRight：焦点移到下一个节点（a1 → a2）
    fireEvent.keyDown(a1, { key: 'ArrowRight' });
    expect(screen.getByTestId('relation-focus-kp.a2')).toBeInTheDocument();
    expect(screen.queryByTestId('relation-focus-kp.a1')).toBeNull();
    expect(a2).toHaveAttribute('tabindex', '0');
    expect(a1).toHaveAttribute('tabindex', '-1');

    // ArrowLeft：回到 a1
    fireEvent.keyDown(a2, { key: 'ArrowLeft' });
    expect(screen.getByTestId('relation-focus-kp.a1')).toBeInTheDocument();

    // End → 最后（t1）；再 ArrowRight 循环回第一个（a1）
    fireEvent.keyDown(a1, { key: 'End' });
    expect(screen.getByTestId('relation-focus-kp.t1')).toBeInTheDocument();
    fireEvent.keyDown(t1, { key: 'ArrowRight' });
    expect(screen.getByTestId('relation-focus-kp.a1')).toBeInTheDocument();

    // Home → 第一个
    fireEvent.keyDown(screen.getByTestId('relation-node-kp.t1'), { key: 'Home' });
    expect(screen.getByTestId('relation-focus-kp.a1')).toBeInTheDocument();

    // 未处理的键不触发选择
    fireEvent.keyDown(a1, { key: 'a' });
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('hover 节点高亮其邻居与相连边，并淡化其余；移出恢复', () => {
    render(<RelationGraph nodes={graphNodes} edges={graphEdges} />);
    const a2 = screen.getByTestId('relation-node-kp.a2');
    const t1 = screen.getByTestId('relation-node-kp.t1');
    const a1a2 = screen.getByTestId('relation-edge-kp.a1-kp.a2-prerequisite');
    const a1t1 = screen.getByTestId('relation-edge-kp.a1-kp.t1-related');

    expect(a1a2).toHaveAttribute('stroke-opacity', '0.8');
    expect(t1).toHaveAttribute('opacity', '1');

    fireEvent.mouseEnter(t1);
    // t1 的邻居只有 a1：a1–a2 边未命中焦点 → 0.15；a1–t1 边命中 → 1；a2 节点变淡
    expect(a1t1).toHaveAttribute('stroke-opacity', '1');
    expect(a1a2).toHaveAttribute('stroke-opacity', '0.15');
    expect(a2).toHaveAttribute('opacity', '0.35');
    expect(t1).toHaveAttribute('opacity', '1');

    fireEvent.mouseLeave(t1);
    expect(a1a2).toHaveAttribute('stroke-opacity', '0.8');
    expect(a1t1).toHaveAttribute('stroke-opacity', '0.8');
    expect(a2).toHaveAttribute('opacity', '1');
  });

  it('节点超过 18 个时默认隐藏标签，选中后显示该节点标签', () => {
    const many: GraphNode[] = Array.from({ length: 20 }, (_, i) => ({
      kpId: `kp.n${String(i).padStart(2, '0')}`,
      title: `知识点${i}`,
      subject: '会计学',
      learned: i % 2 === 0,
    }));
    render(<RelationGraph nodes={many} edges={[]} />);
    expect(screen.queryByTestId('relation-label-kp.n00')).toBeNull();
    fireEvent.click(screen.getByTestId('relation-node-kp.n00'));
    expect(screen.getByTestId('relation-label-kp.n00')).toHaveTextContent('知识点0');
  });

  it('height 覆盖 viewBox 高度；showLegend=false 不渲染图例；title 截断', () => {
    const { unmount } = render(<RelationGraph nodes={graphNodes} edges={graphEdges} height={500} />);
    expect(screen.getByTestId('relation-graph')).toHaveAttribute('viewBox', '0 0 640 500');
    unmount();

    render(
      <RelationGraph
        nodes={[{ kpId: 'kp.long', title: '一个非常非常长的知识点标题', subject: '' }]}
        edges={[]}
        showLegend={false}
      />,
    );
    expect(screen.getByTestId('relation-graph')).toHaveAttribute('viewBox', '0 0 640 420');
    expect(screen.queryByTestId('relation-legend')).toBeNull();
    expect(screen.getByTestId('relation-label-kp.long')).toHaveTextContent('一个非常非常长的…');
    // 空学科归入「未分组」
    expect(screen.getByTestId('relation-group-未分组')).toBeInTheDocument();

    expect(truncateGraphText('一二三四五六七八九十', 8)).toBe('一二三四五六七八…');
    expect(truncateGraphText('短标题', 8)).toBe('短标题');
  });
});
