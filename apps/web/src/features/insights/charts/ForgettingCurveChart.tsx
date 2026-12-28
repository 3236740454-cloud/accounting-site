import { useMemo, type CSSProperties } from 'react';
import { useChartWidth } from './useChartWidth';
import styles from './charts.module.css';

/** 曲线数据点：day = 距今天数（0 为今天），retention = 记忆保持率（0..1）。 */
export interface CurvePoint {
  day: number;
  retention: number;
}

/** 竖直标记：kind 例如 'review'（复习）、'exam'（考试）、'today'（今日）等，原样显示。 */
export interface CurveMark {
  day: number;
  kind: string;
}

export interface ForgettingCurveChartProps {
  /** 遗忘曲线数据点（顺序不限，内部按 day 升序归一化）。 */
  series: CurvePoint[];
  /** 竖直标记线（今日/复习/考试等）。 */
  marks?: CurveMark[];
  /** 需要高亮的数据点 day（如答错日）。 */
  highlightDays?: number[];
  /** 图表高度（px），默认 260，范围 160..480；宽度随容器自适应（280..640）。 */
  height?: number;
  /** 无障碍名称，同时作为 <title>；缺省按数据自动生成。 */
  ariaLabel?: string;
  /** 是否显示图例，默认 true。 */
  showLegend?: boolean;
  /** 空态标题覆盖。 */
  emptyText?: string;
}

const Y_TICKS = [0, 0.25, 0.5, 0.75, 1] as const;
const DEFAULT_HEIGHT = 260;
const PAD = { top: 30, right: 18, bottom: 34, left: 48 } as const;
const AREA_BASE_Y = 0;

const round2 = (n: number): number => Math.round(n * 100) / 100;
const toPercent = (retention: number): string => `${Math.round(clampRetention(retention) * 100)}%`;

/** 保持率归一化到 0..1；非有限值视为 0。 */
export function clampRetention(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** 过滤非法点、按 day 升序排序；同一天出现多次时保留后者。 */
export function normalizeCurveSeries(series: readonly CurvePoint[]): CurvePoint[] {
  const byDay = new Map<number, number>();
  for (const point of series) {
    if (!point || !Number.isFinite(point.day) || !Number.isFinite(point.retention)) continue;
    byDay.set(Math.max(0, point.day), clampRetention(point.retention));
  }
  return Array.from(byDay.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([day, retention]) => ({ day, retention }));
}

/** 横轴刻度：≤30 天固定 0/7/14/21/30，>30 天每 7 天一个刻度并补上最大值。 */
export function buildDayTicks(maxDay: number): number[] {
  const safeMax = Math.max(30, Math.ceil(Number.isFinite(maxDay) ? maxDay : 30));
  if (safeMax <= 30) return [0, 7, 14, 21, 30];
  const ticks: number[] = [];
  for (let day = 0; day <= safeMax; day += 7) ticks.push(day);
  if (ticks[ticks.length - 1] !== safeMax) ticks.push(safeMax);
  return ticks;
}

/** 取某一天的保持率：精确命中取该点；区间内线性插值；两端夹取。无数据返回 null。 */
export function retentionAtDay(series: readonly CurvePoint[], day: number): number | null {
  const points = normalizeCurveSeries(series);
  if (points.length === 0) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  if (day <= first.day) return first.retention;
  if (day >= last.day) return last.retention;
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    if (point && point.day === day) return point.retention;
  }
  let lower = first;
  let upper = last;
  for (const point of points) {
    if (point.day <= day) lower = point;
    if (point.day >= day) {
      upper = point;
      break;
    }
  }
  if (upper.day === lower.day) return lower.retention;
  const ratio = (day - lower.day) / (upper.day - lower.day);
  return clampRetention(lower.retention + (upper.retention - lower.retention) * ratio);
}

interface NormalizedMark {
  day: number;
  kinds: string[];
}

interface LegendItem {
  key: string;
  label: string;
  kind: 'swatch' | 'dot' | 'dash';
  color: string;
}

function legendItemStyle(item: LegendItem): CSSProperties {
  if (item.kind === 'swatch') return { backgroundColor: item.color };
  if (item.kind === 'dot') return { borderColor: item.color, backgroundColor: 'var(--c-surface)' };
  return { color: item.color };
}

/**
 * 遗忘曲线（纯 SVG 自绘，无第三方图表库）：
 * 横轴 0..maxDay 天（至少 30 天，固定 7 天刻度），纵轴保持率 0..100%；
 * 面积 + 折线 + 数据点 + 今日线 + 标记线 + 高亮日。颜色全部来自 CSS 变量。
 */
export function ForgettingCurveChart({
  series,
  marks,
  highlightDays,
  height,
  ariaLabel,
  showLegend = true,
  emptyText,
}: ForgettingCurveChartProps) {
  const [wrapRef, width] = useChartWidth<HTMLDivElement>();

  const points = useMemo(() => normalizeCurveSeries(series), [series]);
  const safeMarks = useMemo<NormalizedMark[]>(() => {
    const kindsByDay = new Map<number, string[]>();
    for (const mark of marks ?? []) {
      if (!mark || !Number.isFinite(mark.day) || mark.day < 0) continue;
      const day = Math.floor(mark.day);
      const kind = typeof mark.kind === 'string' && mark.kind.trim() !== '' ? mark.kind.trim() : '标记';
      const list = kindsByDay.get(day);
      if (list) {
        if (!list.includes(kind)) list.push(kind);
      } else {
        kindsByDay.set(day, [kind]);
      }
    }
    return Array.from(kindsByDay.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([day, kinds]) => ({ day, kinds }));
  }, [marks]);

  const highlightList = useMemo<number[]>(() => {
    const set = new Set<number>();
    for (const day of highlightDays ?? []) {
      if (Number.isFinite(day) && day >= 0) set.add(day);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [highlightDays]);

  const chartHeight =
    height !== undefined && Number.isFinite(height)
      ? Math.max(160, Math.min(480, Math.round(height)))
      : DEFAULT_HEIGHT;

  if (points.length === 0) {
    return (
      <div className={styles.empty} role="status" data-testid="forgetting-empty">
        <p className={styles.emptyTitle}>{emptyText ?? '暂无遗忘曲线数据'}</p>
        <p className={styles.emptyDesc}>完成学习或复习后，这里会显示记忆保持率随时间的变化。</p>
      </div>
    );
  }

  const W = width;
  const H = chartHeight;
  const plotW = Math.max(40, W - PAD.left - PAD.right);
  const plotH = Math.max(40, H - PAD.top - PAD.bottom);
  const yBase = PAD.top + plotH;

  let lastDay = 0;
  for (const point of points) lastDay = Math.max(lastDay, point.day);
  let lastMarkDay = 0;
  for (const mark of safeMarks) lastMarkDay = Math.max(lastMarkDay, mark.day);
  const maxDay = Math.max(30, Math.ceil(lastDay), Math.ceil(lastMarkDay));

  const xOf = (day: number): number => PAD.left + (Math.min(Math.max(day, 0), maxDay) / maxDay) * plotW;
  const yOf = (retention: number): number => PAD.top + (1 - clampRetention(retention)) * plotH;

  const dayTicks = buildDayTicks(maxDay);
  const visibleMarks = safeMarks.filter((mark) => mark.day <= maxDay);
  const visibleHighlights = highlightList.filter((day) => day <= maxDay);
  const highlightSet = new Set(visibleHighlights);
  const hasTodayMark = visibleMarks.some((mark) => mark.day === 0);

  const first = points[0];
  const last = points[points.length - 1];
  const label =
    ariaLabel ??
    `遗忘曲线：${points.length} 个数据点，第 ${first?.day ?? 0} 天保持率 ${toPercent(first?.retention ?? 0)}%，第 ${last?.day ?? 0} 天保持率 ${toPercent(last?.retention ?? 0)}%` +
      (visibleHighlights.length > 0 ? `，高亮 ${visibleHighlights.length} 天` : '');

  const linePoints = points.map((point) => `${round2(xOf(point.day))},${round2(yOf(point.retention))}`).join(' ');
  const areaPath =
    points.length > 1
      ? `M ${round2(xOf(points[0]?.day ?? 0))} ${round2(yBase)} ` +
        points.map((point) => `L ${round2(xOf(point.day))} ${round2(yOf(point.retention))}`).join(' ') +
        ` L ${round2(xOf(points[points.length - 1]?.day ?? 0))} ${round2(yBase)} Z`
      : '';
  const todayX = xOf(0);

  const legend: LegendItem[] = [
    { key: 'curve', label: '保持率曲线', kind: 'swatch', color: 'var(--c-accent)' },
    { key: 'point', label: '数据点', kind: 'dot', color: 'var(--c-accent)' },
    ...(visibleHighlights.length > 0
      ? [{ key: 'highlight', label: '高亮日', kind: 'dot', color: 'var(--c-danger)' } as LegendItem]
      : []),
    { key: 'today', label: '今日线', kind: 'dash', color: 'var(--c-accent)' },
    { key: 'mark', label: '标记线', kind: 'dash', color: 'var(--c-text-muted)' },
  ];

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <svg
        role="img"
        aria-label={label}
        data-testid="forgetting-curve"
        className={styles.svg}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{label}</title>
        <desc>
          {`横轴为距今天数（0–${maxDay} 天），纵轴为记忆保持率（0–100%）。曲线从第 ${first?.day ?? 0} 天 ${toPercent(first?.retention ?? 0)} 到第 ${last?.day ?? 0} 天 ${toPercent(last?.retention ?? 0)}。`}
        </desc>

        {/* 网格与刻度 */}
        <g aria-hidden="true">
          {Y_TICKS.map((tick) => {
            const y = round2(yOf(tick));
            return (
              <g key={`y-${tick}`}>
                <line
                  data-testid={`curve-grid-y-${Math.round(tick * 100)}`}
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="var(--c-border)"
                  strokeWidth={1}
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                />
                <text
                  x={PAD.left - 8}
                  y={round2(y + 4)}
                  textAnchor="end"
                  fontSize={11}
                  fill="var(--c-text-muted)"
                >
                  {Math.round(tick * 100)}%
                </text>
              </g>
            );
          })}
          {dayTicks.map((tick) => {
            const x = round2(xOf(tick));
            return (
              <g key={`x-${tick}`}>
                <line
                  data-testid={`curve-grid-x-${tick}`}
                  x1={x}
                  x2={x}
                  y1={PAD.top}
                  y2={yBase}
                  stroke="var(--c-border)"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <text x={x} y={H - 10} textAnchor="middle" fontSize={11} fill="var(--c-text-muted)">
                  {tick} 天
                </text>
              </g>
            );
          })}
          <line
            data-testid="curve-axis"
            x1={PAD.left}
            x2={PAD.left + plotW}
            y1={yBase}
            y2={yBase}
            stroke="var(--c-border-strong)"
            strokeWidth={1}
          />
        </g>

        {/* 面积与曲线 */}
        {areaPath !== '' && (
          <path data-testid="curve-area" d={areaPath} fill="var(--c-accent)" fillOpacity={0.08} stroke="none" />
        )}
        {points.length > 1 && (
          <polyline
            data-testid="curve-line"
            points={linePoints}
            fill="none"
            stroke="var(--c-accent)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* 今日线（x = 0） */}
        <line
          data-testid="today-line"
          x1={round2(todayX)}
          x2={round2(todayX)}
          y1={PAD.top}
          y2={yBase}
          stroke="var(--c-accent)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
        {!hasTodayMark && (
          <text
            data-testid="today-label"
            x={round2(todayX + 4)}
            y={PAD.top - 8}
            textAnchor="start"
            fontSize={11}
            fontWeight={600}
            fill="var(--c-accent)"
          >
            今日
          </text>
        )}

        {/* 标记线 */}
        {visibleMarks.map((mark) => {
          const x = round2(xOf(mark.day));
          const onLeftEdge = mark.day === 0;
          const nearRight = x > PAD.left + plotW * 0.75;
          const anchor: 'start' | 'end' | 'middle' = onLeftEdge ? 'start' : nearRight ? 'end' : 'middle';
          const labelX = onLeftEdge ? x + 4 : nearRight ? x - 4 : x;
          return (
            <g key={`mark-${mark.day}`}>
              <line
                data-testid={`curve-mark-${mark.day}`}
                x1={x}
                x2={x}
                y1={PAD.top}
                y2={yBase}
                stroke="var(--c-text-muted)"
                strokeWidth={1}
                strokeDasharray="2 3"
                opacity={0.8}
              />
              <text
                data-testid={`curve-mark-label-${mark.day}`}
                x={round2(labelX)}
                y={PAD.top - 8}
                textAnchor={anchor}
                fontSize={11}
                fill="var(--c-text-muted)"
              >
                {mark.day === 0 ? `今日 · ${mark.kinds.join(' / ')}` : `${mark.day} 天 · ${mark.kinds.join(' / ')}`}
              </text>
            </g>
          );
        })}

        {/* 高亮日 */}
        {visibleHighlights.map((day) => {
          const x = round2(xOf(day));
          const retention = retentionAtDay(points, day) ?? 0;
          const y = round2(yOf(retention));
          return (
            <g key={`highlight-${day}`}>
              <line
                x1={x}
                x2={x}
                y1={PAD.top}
                y2={yBase}
                stroke="var(--c-danger)"
                strokeWidth={1}
                strokeOpacity={0.35}
              />
              <circle
                data-testid={`curve-highlight-${day}`}
                cx={x}
                cy={y}
                r={5.5}
                fill="var(--c-danger)"
                stroke="var(--c-surface)"
                strokeWidth={1.5}
              >
                <title>{`高亮日：第 ${day} 天 · 保持率 ${toPercent(retention)}`}</title>
              </circle>
            </g>
          );
        })}

        {/* 数据点 */}
        {points.map((point) => {
          if (highlightSet.has(point.day)) return null;
          return (
            <circle
              key={`point-${point.day}`}
              data-testid={`curve-point-${point.day}`}
              cx={round2(xOf(point.day))}
              cy={round2(yOf(point.retention))}
              r={3.2}
              fill="var(--c-surface)"
              stroke="var(--c-accent)"
              strokeWidth={1.5}
            >
              <title>{`第 ${point.day} 天 · 保持率 ${toPercent(point.retention)}`}</title>
            </circle>
          );
        })}
      </svg>

      {showLegend && (
        <ul className={styles.legend} data-testid="forgetting-legend">
          {legend.map((item) => (
            <li key={item.key} className={styles.legendItem}>
              {item.kind === 'dash' ? (
                <span className={styles.legendDash} style={legendItemStyle(item)} aria-hidden="true" />
              ) : (
                <span
                  className={item.kind === 'dot' ? styles.legendDot : styles.legendSwatch}
                  style={legendItemStyle(item)}
                  aria-hidden="true"
                />
              )}
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default ForgettingCurveChart;
