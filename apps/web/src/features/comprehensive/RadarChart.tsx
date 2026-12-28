import { formatPercent } from './format';
import type { RadarModel, RadarSeries } from './transforms';
import styles from './comprehensive.module.css';

export interface RadarChartProps {
  model: RadarModel;
}

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 108;
const LEVELS = [0.25, 0.5, 0.75, 1];

/** 系列样式：引用 tokens.css 语义色 + 线型区分（不只靠颜色）。 */
const SERIES_STYLE = [
  { token: 'var(--c-accent)', dash: undefined },
  { token: 'var(--c-info)', dash: '6 3' },
  { token: 'var(--c-warn)', dash: '2 3' },
] as const;

function seriesStyle(index: number) {
  return SERIES_STYLE[index % SERIES_STYLE.length] ?? SERIES_STYLE[0];
}

function angleFor(index: number, count: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / count;
}

function pointOn(radius: number, angle: number): [number, number] {
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)];
}

function polygonPoints(values: Array<number | null>, count: number, radius: number): string {
  const points: string[] = [];
  for (let i = 0; i < count; i++) {
    const value = Math.max(0, Math.min(1, values[i] ?? 0));
    const [x, y] = pointOn(radius * value, angleFor(i, count));
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

function hasAnyValue(series: RadarSeries): boolean {
  return series.values.some((value) => value !== null && Number.isFinite(value));
}

function valueText(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : formatPercent(value);
}

/**
 * 记忆雷达（SVG 自绘，0–1 尺度）。数据来自 buildMemoryRadar：
 * 轴 = 学科（内容已加载且可映射）或题目（回退），系列 = 正确率 / 覆盖度 / 相对练习量。
 * 无障碍：role="img" + aria-label（含结论）；图例 + 同源数据表兜底。
 */
export function RadarChart({ model }: RadarChartProps) {
  const count = model.axes.length;
  const series = model.series.filter(hasAnyValue);

  return (
    <div className={styles.section}>
      <div className={styles.radarLayout}>
        <svg
          className={styles.radarSvg}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={`记忆雷达图：${model.summary}。所用字段：${model.fields}`}
          data-testid="radar-svg"
        >
          {/* 网格环 */}
          {LEVELS.map((level) => (
            <polygon
              key={`grid-${level}`}
              points={polygonPoints(new Array<number>(count).fill(level), count, RADIUS)}
              fill="none"
              stroke="var(--c-border)"
              strokeWidth={1}
            />
          ))}
          {/* 轴线 */}
          {model.axes.map((axis, index) => {
            const [x, y] = pointOn(RADIUS, angleFor(index, count));
            return (
              <line
                key={`axis-${axis}`}
                x1={CENTER}
                y1={CENTER}
                x2={x}
                y2={y}
                stroke="var(--c-border)"
                strokeWidth={1}
              />
            );
          })}
          {/* 轴标签 */}
          {model.axes.map((axis, index) => {
            const angle = angleFor(index, count);
            const [x, y] = pointOn(RADIUS + 20, angle);
            const cos = Math.cos(angle);
            const textAnchor = Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'start' : 'end';
            const dominantBaseline = Math.abs(cos) < 0.3 ? (Math.sin(angle) > 0 ? 'hanging' : 'auto') : 'middle';
            return (
              <text
                key={`label-${axis}`}
                className={styles.radarAxisLabel}
                x={x}
                y={y}
                textAnchor={textAnchor}
                dominantBaseline={dominantBaseline}
              >
                {axis}
              </text>
            );
          })}
          {/* 系列 */}
          {series.map((item, index) => {
            const style = seriesStyle(index);
            const polygon = polygonPoints(item.values, count, RADIUS);
            return (
              <g key={item.id} data-testid={`radar-series-${item.id}`}>
                <polygon
                  points={polygon}
                  fill={style.token}
                  fillOpacity={0.12}
                  stroke={style.token}
                  strokeWidth={2}
                  strokeDasharray={style.dash}
                  strokeLinejoin="round"
                />
                {item.values.map((value, axisIndex) => {
                  if (value === null) return null;
                  const angle = angleFor(axisIndex, count);
                  const [x, y] = pointOn(RADIUS * Math.max(0, Math.min(1, value)), angle);
                  return (
                    <circle key={`dot-${item.id}-${axisIndex}`} cx={x} cy={y} r={3} fill={style.token} />
                  );
                })}
              </g>
            );
          })}
        </svg>

        <div className={styles.section}>
          <p className={styles.radarSummary}>{model.summary}</p>
          <ul className={styles.radarLegend}>
            {series.map((item, index) => {
              const style = seriesStyle(index);
              return (
                <li key={item.id}>
                  <span
                    className={styles.legendSwatch}
                    style={{
                      borderTopColor: style.token,
                      borderTopStyle: style.dash ? 'dashed' : 'solid',
                    }}
                  />
                  {item.label}
                </li>
              );
            })}
          </ul>
          <p className={styles.sectionDesc}>尺度 0–100%（愈靠外愈高）；虚线系列用于区分不同指标。</p>
        </div>
      </div>

      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <caption className={styles.tableCaption}>雷达图数据表（与上图同源）</caption>
          <thead>
            <tr>
              <th scope="col">维度</th>
              {series.map((item) => (
                <th key={item.id} scope="col" className="num">
                  {item.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.axes.map((axis, axisIndex) => (
              <tr key={axis}>
                <th scope="row">{axis}</th>
                {series.map((item) => (
                  <td key={item.id} className={styles.num}>
                    {valueText(item.values[axisIndex])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
