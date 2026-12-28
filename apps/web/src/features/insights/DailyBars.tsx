import type { InsightsDaily } from '@accounting/contracts';
import styles from './InsightsPage.module.css';

export interface DailyBarsProps {
  daily: InsightsDaily[];
  ariaLabel?: string;
}

const W = 640;
const H = 180;
const PAD_L = 34;
const PAD_R = 10;
const PAD_T = 14;
const PAD_B = 26;

/**
 * 近 N 天每日题量柱状图（纯 SVG，无三方依赖）。
 * 0 题的日子不画柱（不产生零高度矩形），x 轴每 5 天 + 最后一天打刻度。
 */
export function DailyBars({ daily, ariaLabel = '近 30 天每日题量柱状图' }: DailyBarsProps) {
  if (daily.length === 0) return null;
  const chartW = W - PAD_L - PAD_R;
  const chartH = H - PAD_T - PAD_B;
  const max = Math.max(1, ...daily.map((d) => d.reviews));
  const bw = chartW / daily.length;
  const barW = Math.max(2, Math.min(14, bw * 0.62));

  return (
    <figure className={styles.barsFigure}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.barsSvg}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <line x1={PAD_L} y1={PAD_T + chartH} x2={W - PAD_R} y2={PAD_T + chartH} className={styles.axis} />
        <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PAD_T + chartH} className={styles.axis} />
        <text x={PAD_L - 6} y={PAD_T + chartH} className={styles.tick} textAnchor="end">
          0
        </text>
        <text x={PAD_L - 6} y={PAD_T + 5} className={styles.tick} textAnchor="end">
          {max}
        </text>
        {daily.map((d, i) => {
          if (d.reviews <= 0) return null;
          const h = Math.max(1, (d.reviews / max) * chartH);
          return (
            <rect
              key={d.dayKey}
              data-testid={`bar-${d.dayKey}`}
              x={PAD_L + i * bw + (bw - barW) / 2}
              y={PAD_T + chartH - h}
              width={barW}
              height={h}
              rx={2}
              className={styles.bar}
            >
              <title>
                {d.dayKey}：{d.reviews} 题，正确 {d.correct}
              </title>
            </rect>
          );
        })}
        {daily.map((d, i) =>
          i % 5 === 0 || i === daily.length - 1 ? (
            <text
              key={`x-${d.dayKey}`}
              x={PAD_L + i * bw + bw / 2}
              y={H - 8}
              textAnchor="middle"
              className={styles.tick}
            >
              {d.dayKey.slice(5)}
            </text>
          ) : null,
        )}
      </svg>
    </figure>
  );
}
