import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useChartWidth } from './useChartWidth';
import styles from './charts.module.css';

/** 关联图谱节点：一个知识点。 */
export interface GraphNode {
  kpId: string;
  title: string;
  subject: string;
  learned?: boolean;
  /** 可提取性 R（0..1）；缺省/非有限值不画环。 */
  retrievability?: number;
}

/** 关联图谱边：from → to，type 建议取 'prerequisite' | 'related' | 'confusable' | 'other'。 */
export interface GraphEdge {
  from: string;
  to: string;
  type: string;
}

export interface RelationGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** 点击/键盘选中节点时回调（传入 kpId）。 */
  onSelect?: (kpId: string) => void;
  /** 图谱高度（px），默认 420，范围 260..720；宽度随容器自适应（280..640）。 */
  height?: number;
  /** 受控选中节点；未传时为非受控（点击内部高亮）。 */
  selectedKpId?: string | null;
  /** 无障碍名称。 */
  ariaLabel?: string;
  /** 是否显示图例，默认 true。 */
  showLegend?: boolean;
  /** 空态标题覆盖。 */
  emptyText?: string;
}

export interface RelationNodeLayout {
  kpId: string;
  x: number;
  y: number;
  r: number;
  groupIndex: number;
}

export interface RelationGroupLayout {
  subject: string;
  x: number;
  y: number;
  count: number;
}

export interface RelationGraphLayout {
  width: number;
  height: number;
  nodes: RelationNodeLayout[];
  groups: RelationGroupLayout[];
}

export const EDGE_TYPE_ORDER = ['prerequisite', 'related', 'confusable', 'other'] as const;
export type EdgeTypeKey = (typeof EDGE_TYPE_ORDER)[number];

export interface EdgeTypeMeta {
  label: string;
  stroke: string;
  dash?: string;
}

/** 边类型 → 文案与颜色（只用 CSS 变量）。 */
export const EDGE_TYPE_META: Record<EdgeTypeKey, EdgeTypeMeta> = {
  prerequisite: { label: '先修', stroke: 'var(--c-info)' },
  related: { label: '关联', stroke: 'var(--c-text-muted)', dash: '5 4' },
  confusable: { label: '易混', stroke: 'var(--c-warn)', dash: '2 3' },
  other: { label: '其它', stroke: 'var(--c-border-strong)', dash: '1 3' },
};

/** 未知边类型归入 'other'。 */
export function edgeTypeKey(type: string): EdgeTypeKey {
  return (EDGE_TYPE_ORDER as readonly string[]).includes(type) ? (type as EdgeTypeKey) : 'other';
}

/** 截断过长文本（按字符而非 UTF-16 码元），用于 SVG 标签。 */
export function truncateGraphText(text: string, max = 8): string {
  const chars = Array.from(typeof text === 'string' ? text : '');
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, max).join('')}…`;
}

const DEFAULT_GRAPH_HEIGHT = 420;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 确定性布局（无随机、无迭代）：
 * 1. 按 subject 分组（组名按字符序排序，与输入顺序无关）；组内按 kpId 字符序排序；
 * 2. 组中心均匀排在一个圆环上（1 组时居中）；组内节点排在各自小圆环上；
 * 3. 节点半径随组内最大节点数收缩，保证小屏不重叠到出界。
 */
export function layoutRelationGraph(
  nodes: readonly GraphNode[],
  width: number,
  height: number,
): RelationGraphLayout {
  const W = Math.max(240, Math.round(Number.isFinite(width) ? width : 640));
  const H = Math.max(240, Math.round(Number.isFinite(height) ? height : DEFAULT_GRAPH_HEIGHT));
  const cx = W / 2;
  const cy = H / 2;

  const seen = new Set<string>();
  const unique: GraphNode[] = [];
  for (const node of nodes) {
    if (!node || typeof node.kpId !== 'string' || node.kpId === '' || seen.has(node.kpId)) continue;
    seen.add(node.kpId);
    unique.push(node);
  }

  const groupsMap = new Map<string, GraphNode[]>();
  for (const node of unique) {
    const subject = (node.subject ?? '').trim() || '未分组';
    const list = groupsMap.get(subject);
    if (list) list.push(node);
    else groupsMap.set(subject, [node]);
  }

  const subjects = Array.from(groupsMap.keys()).sort(compareText);
  const groupCount = subjects.length;

  let maxCount = 1;
  for (const subject of subjects) {
    maxCount = Math.max(maxCount, groupsMap.get(subject)?.length ?? 0);
  }

  const widthScale = W < 420 ? 0.9 : 1;
  const r = round2(clamp(14 - Math.max(0, maxCount - 6) * 0.8, 6, 14) * widthScale);
  const innerCap = Math.max(26, Math.min(W, H) * 0.26);
  const innerRadiusFor = (count: number): number =>
    count <= 1 ? 0 : round2(Math.min(innerCap, Math.max(24, (r + 4) / Math.sin(Math.PI / count))));

  let maxInner = 0;
  for (const subject of subjects) {
    maxInner = Math.max(maxInner, innerRadiusFor(groupsMap.get(subject)?.length ?? 0));
  }
  const maxExtent = maxInner + r + 16;
  const ringLimit = Math.min(W / 2 - 20, H / 2 - 20) - maxExtent;
  const groupRing = groupCount <= 1 ? 0 : Math.max(0, ringLimit);

  const outNodes: RelationNodeLayout[] = [];
  const outGroups: RelationGroupLayout[] = [];

  subjects.forEach((subject, gi) => {
    const members = (groupsMap.get(subject) ?? []).slice().sort((a, b) => compareText(a.kpId, b.kpId));
    const n = members.length;
    const baseAngle = groupCount <= 1 ? 0 : -Math.PI / 2 + (2 * Math.PI * gi) / groupCount;
    const gx = groupCount <= 1 ? cx : cx + groupRing * Math.cos(baseAngle);
    const gy = groupCount <= 1 ? cy : cy + groupRing * Math.sin(baseAngle);
    const inner = innerRadiusFor(n);

    members.forEach((member, ni) => {
      const angle = n <= 1 ? 0 : -Math.PI / 2 + (2 * Math.PI * ni) / n + gi * 0.5;
      const x = n <= 1 ? gx : gx + inner * Math.cos(angle);
      const y = n <= 1 ? gy : gy + inner * Math.sin(angle);
      outNodes.push({ kpId: member.kpId, x: round2(x), y: round2(y), r, groupIndex: gi });
    });

    outGroups.push({ subject, x: round2(gx), y: round2(gy), count: n });
  });

  return { width: W, height: H, nodes: outNodes, groups: outGroups };
}

const clamp01 = (n: number): number => clamp(n, 0, 1);

interface ValidEdge {
  key: string;
  from: string;
  to: string;
  type: string;
  typeKey: EdgeTypeKey;
}

interface LegendItem {
  key: string;
  label: string;
  fill: string;
  border: string;
}

/**
 * 知识点关联图谱（纯 SVG 自绘，确定性分组环布局）：
 * - 节点按学科分组着色：已学 = 实心 success，未学 = 空心 surface；
 * - 可提取性 R 画成外环（≥0.7 success / ≥0.4 warn / 其余 danger），R 越大越不透明；
 * - 边 4 类：prerequisite / related / confusable / other，颜色与虚线样式用 CSS 变量；
 * - 交互：hover 高亮邻居并淡化其余；点击或 Enter/Space 选中并触发 onSelect；
 *   方向键在节点间移动焦点（roving tabindex），Home/End 跳首尾。
 */
export function RelationGraph({
  nodes,
  edges,
  onSelect,
  height,
  selectedKpId,
  ariaLabel,
  showLegend = true,
  emptyText,
}: RelationGraphProps) {
  const [wrapRef, width] = useChartWidth<HTMLDivElement>();
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const H =
    height !== undefined && Number.isFinite(height)
      ? clamp(Math.round(height), 260, 720)
      : DEFAULT_GRAPH_HEIGHT;
  const layout = useMemo(() => layoutRelationGraph(nodes, width, H), [nodes, width, H]);
  const nodeById = useMemo(() => {
    const map = new Map<string, RelationNodeLayout>();
    for (const node of layout.nodes) map.set(node.kpId, node);
    return map;
  }, [layout]);
  const nodeMeta = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const node of nodes) {
      if (node && typeof node.kpId === 'string' && !map.has(node.kpId)) map.set(node.kpId, node);
    }
    return map;
  }, [nodes]);
  const validEdges = useMemo<ValidEdge[]>(() => {
    const seenEdge = new Set<string>();
    const out: ValidEdge[] = [];
    for (const edge of edges) {
      if (!edge || edge.from === edge.to) continue;
      if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) continue;
      const typeKey = edgeTypeKey(edge.type);
      const key = `${edge.from}->${edge.to}:${typeKey}`;
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      out.push({ key, from: edge.from, to: edge.to, type: typeof edge.type === 'string' ? edge.type : 'other', typeKey });
    }
    return out;
  }, [edges, nodeById]);

  const [innerSelected, setInnerSelected] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const nodeRefs = useRef(new Map<string, SVGGElement>());

  const activeId = selectedKpId !== undefined ? selectedKpId : innerSelected;
  const activeValid = activeId !== null && activeId !== undefined && nodeById.has(activeId) ? activeId : null;
  const focusKey =
    hoverId !== null && nodeById.has(hoverId)
      ? hoverId
      : focusId !== null && nodeById.has(focusId)
        ? focusId
        : activeValid;
  const neighborIds = useMemo(() => {
    const set = new Set<string>();
    if (focusKey === null) return set;
    set.add(focusKey);
    for (const edge of validEdges) {
      if (edge.from === focusKey) set.add(edge.to);
      if (edge.to === focusKey) set.add(edge.from);
    }
    return set;
  }, [focusKey, validEdges]);

  if (layout.nodes.length === 0) {
    return (
      <div className={styles.empty} role="status" data-testid="relation-empty">
        <p className={styles.emptyTitle}>{emptyText ?? '暂无关联图谱数据'}</p>
        <p className={styles.emptyDesc}>当知识点之间建立关联后，这里会显示关系图谱。</p>
      </div>
    );
  }

  const order = layout.nodes.map((node) => node.kpId);
  const tabbableId =
    focusId !== null && nodeById.has(focusId) ? focusId : (activeValid ?? order[0] ?? null);

  const select = (kpId: string): void => {
    if (selectedKpId === undefined) setInnerSelected(kpId);
    onSelect?.(kpId);
  };

  const moveFocus = (index: number): void => {
    const target = order[(index + order.length) % order.length];
    if (!target) return;
    setFocusId(target);
    const el = nodeRefs.current.get(target);
    if (el && typeof el.focus === 'function') el.focus();
  };

  const handleNodeKeyDown = (event: KeyboardEvent<SVGGElement>, kpId: string): void => {
    const index = order.indexOf(kpId);
    if (index < 0) return;
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault();
        select(kpId);
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        moveFocus(index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        moveFocus(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveFocus(0);
        break;
      case 'End':
        event.preventDefault();
        moveFocus(order.length - 1);
        break;
      default:
        break;
    }
  };

  const learnedCount = layout.nodes.reduce(
    (count, node) => count + (nodeMeta.get(node.kpId)?.learned === true ? 1 : 0),
    0,
  );
  const showAllLabels = layout.nodes.length <= 18;
  const label = ariaLabel ?? '知识点关联图谱';

  const groupLabelY = (groupIndex: number): number => {
    let minY = Number.POSITIVE_INFINITY;
    for (const node of layout.nodes) {
      if (node.groupIndex === groupIndex) minY = Math.min(minY, node.y);
    }
    if (!Number.isFinite(minY)) return 12;
    return Math.max(12, round2(minY - layout.nodes[0]!.r - 9));
  };

  const legend: LegendItem[] = [
    { key: 'learned', label: '已学', fill: 'var(--c-success)', border: 'var(--c-success)' },
    { key: 'unlearned', label: '未学', fill: 'var(--c-surface-2)', border: 'var(--c-border-strong)' },
    { key: 'retrievability', label: '可提取性环（R）', fill: 'transparent', border: 'var(--c-accent)' },
  ];

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <p className={styles.summary} data-testid="relation-summary">
        {`共 ${layout.nodes.length} 个知识点 · ${validEdges.length} 条关联 · 已学 ${learnedCount} 个`}
      </p>
      <svg
        role="group"
        aria-label={label}
        data-testid="relation-graph"
        className={styles.svg}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {EDGE_TYPE_ORDER.map((key) => {
            const meta = EDGE_TYPE_META[key];
            return (
              <marker
                key={key}
                id={`${uid}-arrow-${key}`}
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={7}
                markerHeight={7}
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={meta.stroke} />
              </marker>
            );
          })}
        </defs>

        {/* 分组标签 */}
        <g aria-hidden="true" pointerEvents="none">
          {layout.groups.map((group, gi) => (
            <text
              key={group.subject}
              data-testid={`relation-group-${group.subject}`}
              x={group.x}
              y={groupLabelY(gi)}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill="var(--c-text-muted)"
            >
              {`${truncateGraphText(group.subject, 10)}（${group.count}）`}
            </text>
          ))}
        </g>

        {/* 边 */}
        <g aria-hidden="true" pointerEvents="none">
          {validEdges.map((edge) => {
            const from = nodeById.get(edge.from);
            const to = nodeById.get(edge.to);
            if (!from || !to) return null;
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 1) return null;
            const ux = dx / dist;
            const uy = dy / dist;
            const x1 = round2(from.x + ux * (from.r + 1));
            const y1 = round2(from.y + uy * (from.r + 1));
            const x2 = round2(to.x - ux * (to.r + 4));
            const y2 = round2(to.y - uy * (to.r + 4));
            const meta = EDGE_TYPE_META[edge.typeKey];
            const incident = focusKey !== null && (edge.from === focusKey || edge.to === focusKey);
            const strokeOpacity = focusKey !== null ? (incident ? 1 : 0.15) : 0.8;
            return (
              <line
                key={edge.key}
                data-testid={`relation-edge-${edge.from}-${edge.to}-${edge.typeKey}`}
                data-edge-type={edge.typeKey}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={meta.stroke}
                strokeWidth={incident ? 2 : 1.2}
                strokeDasharray={meta.dash}
                strokeOpacity={strokeOpacity}
                strokeLinecap="round"
                fill="none"
                markerEnd={`url(#${uid}-arrow-${edge.typeKey})`}
              />
            );
          })}
        </g>

        {/* 节点 */}
        {layout.nodes.map((node) => {
          const meta = nodeMeta.get(node.kpId);
          const title = (meta?.title ?? node.kpId).trim() || node.kpId;
          const subject = ((meta?.subject ?? '').trim() || '未分组');
          const learned = meta?.learned === true;
          const rawRv = meta?.retrievability;
          const hasR = typeof rawRv === 'number' && Number.isFinite(rawRv);
          const rv = hasR ? clamp01(rawRv) : 0;
          const ringColor = rv >= 0.7 ? 'var(--c-success)' : rv >= 0.4 ? 'var(--c-warn)' : 'var(--c-danger)';
          const isSelected = activeValid === node.kpId;
          const isHovered = hoverId === node.kpId;
          const isFocused = focusId === node.kpId;
          const dimmed = focusKey !== null && !neighborIds.has(node.kpId);
          const showLabel = showAllLabels || isSelected || isHovered || isFocused;
          const ringR = node.r + 4;
          const circumference = 2 * Math.PI * ringR;
          const ringDash = rv < 1 ? `${round2(circumference * rv)} ${round2(circumference)}` : undefined;
          const ariaText =
            `知识点：${title}（${subject}）· ${learned ? '已学' : '未学'}` +
            (hasR ? ` · 可提取性 ${Math.round(rv * 100)}%` : '') +
            (isSelected ? ' · 已选中' : '');
          const labelX = clamp(node.x, 46, layout.width - 46);

          return (
            <g
              key={node.kpId}
              ref={(el) => {
                if (el) nodeRefs.current.set(node.kpId, el);
                else nodeRefs.current.delete(node.kpId);
              }}
              role="button"
              tabIndex={node.kpId === tabbableId ? 0 : -1}
              aria-pressed={isSelected}
              aria-label={ariaText}
              data-testid={`relation-node-${node.kpId}`}
              data-learned={learned ? 'true' : 'false'}
              data-retrievability={hasR ? String(round2(rv)) : undefined}
              data-selected={isSelected ? 'true' : undefined}
              className={styles.graphNode}
              opacity={dimmed ? 0.35 : 1}
              onClick={() => select(node.kpId)}
              onKeyDown={(event) => handleNodeKeyDown(event, node.kpId)}
              onMouseEnter={() => setHoverId(node.kpId)}
              onMouseLeave={() => setHoverId((prev) => (prev === node.kpId ? null : prev))}
              onFocus={() => setFocusId(node.kpId)}
              onBlur={() => setFocusId((prev) => (prev === node.kpId ? null : prev))}
            >
              <title>{ariaText}</title>
              <circle cx={node.x} cy={node.y} r={Math.max(node.r + 6, 16)} fill="transparent" />

              {isFocused && (
                <circle
                  data-testid={`relation-focus-${node.kpId}`}
                  cx={node.x}
                  cy={node.y}
                  r={node.r + 10}
                  fill="none"
                  stroke="var(--c-focus)"
                  strokeWidth={2}
                  strokeDasharray="2 3"
                  pointerEvents="none"
                />
              )}

              {hasR && (
                <circle
                  data-testid={`relation-ring-${node.kpId}`}
                  cx={node.x}
                  cy={node.y}
                  r={ringR}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth={2}
                  strokeOpacity={round2(0.25 + 0.75 * rv)}
                  strokeDasharray={ringDash}
                  transform={rv < 1 ? `rotate(-90 ${node.x} ${node.y})` : undefined}
                  pointerEvents="none"
                />
              )}

              {isSelected && (
                <circle
                  data-testid={`relation-selected-${node.kpId}`}
                  cx={node.x}
                  cy={node.y}
                  r={node.r + 7.5}
                  fill="none"
                  stroke="var(--c-accent)"
                  strokeWidth={1.5}
                  strokeDasharray="3 2"
                  pointerEvents="none"
                />
              )}

              <circle
                cx={node.x}
                cy={node.y}
                r={node.r}
                fill={learned ? 'var(--c-success)' : 'var(--c-surface-2)'}
                stroke={isSelected ? 'var(--c-accent)' : learned ? 'var(--c-success)' : 'var(--c-border-strong)'}
                strokeWidth={isSelected ? 2.5 : 1.5}
                pointerEvents="none"
              />

              {isSelected && (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={2.5}
                  fill="var(--c-accent-contrast)"
                  pointerEvents="none"
                />
              )}

              {showLabel && (
                <text
                  data-testid={`relation-label-${node.kpId}`}
                  x={round2(labelX)}
                  y={round2(node.y + node.r + 13)}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--c-text)"
                  pointerEvents="none"
                  aria-hidden="true"
                >
                  {truncateGraphText(title, 8)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {showLegend && (
        <ul className={styles.legend} data-testid="relation-legend">
          {legend.map((item) => (
            <li key={item.key} className={styles.legendItem}>
              <span
                className={styles.legendDot}
                style={{ backgroundColor: item.fill, borderColor: item.border }}
                aria-hidden="true"
              />
              {item.label}
            </li>
          ))}
          {validEdges.length > 0 &&
            EDGE_TYPE_ORDER.map((key) => {
              const meta = EDGE_TYPE_META[key];
              return (
                <li key={key} className={styles.legendItem}>
                  <span
                    className={styles.legendSwatch}
                    style={{ backgroundColor: meta.stroke }}
                    aria-hidden="true"
                  />
                  {meta.label}
                </li>
              );
            })}
        </ul>
      )}
    </div>
  );
}

export default RelationGraph;
