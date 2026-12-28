import type { KeyboardEvent } from 'react';
import type { KnowledgePointDTO } from '@accounting/contracts';
import { truncate } from './format';
import type { ChapterGroup, KpEdge } from './transforms';
import styles from './comprehensive.module.css';

export interface KnowledgeSphere2DProps {
  kps: KnowledgePointDTO[];
  edges: KpEdge[];
  groups: ChapterGroup[];
  pinnedKpIds: ReadonlySet<string>;
  selectedKpId: string | null;
  onSelect: (kpId: string) => void;
  /** 是否在上方渲染迷你关系图（默认 true）。 */
  showGraph?: boolean;
  /** 列表标题（3D 降级 / 主动切换 / ?mode=list 时不同）。 */
  heading?: string;
  description?: string;
}

interface Point {
  x: number;
  y: number;
}

const VIEW_W = 320;
const VIEW_H = 240;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;

/** 章节配色：只引用 tokens.css 已有语义色变量（不写死 hex）。 */
export const CHAPTER_COLOR_TOKENS = [
  'var(--c-info)',
  'var(--c-success)',
  'var(--c-warn)',
  'var(--c-danger)',
  'var(--c-accent)',
  'var(--c-text-muted)',
] as const;

/** 确定性环状布局：章节 → 同心环，KP 按章节内顺序均分角度（无随机数）。 */
export function layoutKpRing(
  groups: ChapterGroup[],
  kps: KnowledgePointDTO[],
): Map<string, Point> {
  const positions = new Map<string, Point>();
  const known = new Set(kps.map((kp) => kp.id));
  groups.forEach((group, chapterIndex) => {
    const list = group.kps.filter((kp) => known.has(kp.id));
    if (list.length === 0) return;
    const radius = 30 + chapterIndex * 22;
    const start = -Math.PI / 2 + chapterIndex * 0.6;
    list.forEach((kp, index) => {
      const angle = start + (index * 2 * Math.PI) / list.length;
      positions.set(kp.id, {
        x: CX + radius * Math.cos(angle),
        y: CY + radius * Math.sin(angle),
      });
    });
  });
  // 未分组（不应出现）兜底：放在最外环
  const rest = kps.filter((kp) => !positions.has(kp.id));
  rest.forEach((kp, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(1, rest.length);
    positions.set(kp.id, {
      x: CX + (30 + groups.length * 22) * Math.cos(angle),
      y: CY + (30 + groups.length * 22) * Math.sin(angle),
    });
  });
  return positions;
}

/**
 * 2D / 列表兜底：与 3D 知识球功能等价——KP 节点可点开详情、已钉/已掌握高亮、关系边。
 * 无 WebGL、低端设备、帧率降级或 ?mode=list 时使用；纯 DOM + SVG，无 three 依赖。
 */
export function KnowledgeSphere2D({
  kps,
  edges,
  groups,
  pinnedKpIds,
  selectedKpId,
  onSelect,
  showGraph = true,
  heading = '知识星图（2D 列表）',
  description,
}: KnowledgeSphere2DProps) {
  const positions = layoutKpRing(groups, kps);
  const chapterTitle = new Map(groups.map((group) => [group.chapterId, group.title]));
  const chapterIndex = new Map(groups.map((group, index) => [group.chapterId, index]));

  const handleKeyDown = (event: KeyboardEvent<SVGGElement>, kpId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(kpId);
    }
  };

  return (
    <div className={styles.section} data-testid="sphere-2d">
      <div>
        <h3 className={styles.kpTitle}>{heading}</h3>
        {description ? <p className={styles.sectionDesc}>{description}</p> : null}
      </div>

      {showGraph && kps.length > 0 ? (
        <svg
          className={styles.miniGraph}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={`知识点关系图（2D），共 ${kps.length} 个知识点`}
          data-testid="kp-mini-graph"
        >
          {edges.map((edge) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            if (!from || !to) return null;
            return (
              <line
                key={`${edge.kind}:${edge.from}->${edge.to}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke="var(--c-border)"
                strokeWidth={edge.kind === 'parent' ? 1.4 : 0.8}
                strokeDasharray={edge.kind === 'parent' ? undefined : '3 3'}
              />
            );
          })}
          {kps.map((kp) => {
            const point = positions.get(kp.id);
            if (!point) return null;
            const pinned = pinnedKpIds.has(kp.id);
            const active = selectedKpId === kp.id;
            const radius = 4 + kp.examWeight * 3;
            const fillToken = CHAPTER_COLOR_TOKENS[(chapterIndex.get(kp.chapterId) ?? 0) % CHAPTER_COLOR_TOKENS.length];
            return (
              <g
                key={kp.id}
                className={styles.miniGraphNode}
                role="button"
                tabIndex={0}
                aria-label={`${kp.title}${pinned ? '（已钉选）' : ''}`}
                aria-pressed={active}
                data-testid={`kp-graph-node-${kp.id}`}
                onClick={() => onSelect(kp.id)}
                onKeyDown={(event) => handleKeyDown(event, kp.id)}
              >
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={active ? radius + 2 : radius}
                  fill={pinned ? 'var(--c-accent)' : fillToken}
                  fillOpacity={active ? 1 : 0.85}
                  stroke={active ? 'var(--c-accent)' : 'var(--c-border)'}
                  strokeWidth={active ? 2 : 1}
                />
                <text className={styles.miniGraphLabel} x={point.x} y={point.y - radius - 4} textAnchor="middle">
                  {truncate(kp.title, 8)}
                </text>
              </g>
            );
          })}
        </svg>
      ) : null}

      <ul className={styles.kpGrid}>
        {kps.map((kp) => {
          const active = selectedKpId === kp.id;
          const pinned = pinnedKpIds.has(kp.id);
          return (
            <li key={kp.id}>
              <button
                type="button"
                className={`${styles.kpButton} ${active ? styles.kpButtonActive : ''}`}
                aria-pressed={active}
                data-testid={`kp-2d-${kp.id}`}
                onClick={() => onSelect(kp.id)}
              >
                <span className={styles.kpTitle}>{kp.title}</span>
                <span className={styles.kpSummary}>{kp.summary}</span>
                <span className={styles.kpMeta}>
                  <span className={styles.tag}>
                    {chapterTitle.get(kp.chapterId) ?? kp.chapterId}
                  </span>
                  <span className={styles.tag}>权重 {Math.round(kp.examWeight * 100)}%</span>
                  {pinned ? (
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>已钉选</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
