import styles from './RingProgress.module.css';

export interface RingProgressProps {
  /** 进度 0..1（超出范围会被夹紧）。 */
  value: number;
  /** 中央文字（如 "42/150"）；为空时显示百分比。 */
  label?: string;
  /** 外径 px，默认 44。 */
  size?: number;
  /** 环宽 px，默认 4。 */
  strokeWidth?: number;
  tone?: 'accent' | 'success' | 'warn';
  /** 无障碍名称；默认 "进度 {pct}%" 或 label。 */
  ariaLabel?: string;
  className?: string;
  title?: string;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

/** 今日进度圆环（05 §3.1 / §9）：role=progressbar，可读数值。 */
export function RingProgress({
  value,
  label,
  size = 44,
  strokeWidth = 4,
  tone = 'accent',
  ariaLabel,
  className,
  title,
}: RingProgressProps) {
  const clamped = clamp01(value);
  const pct = Math.round(clamped * 100);
  const r = 20;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped);
  const text = label ?? `${pct}%`;
  const classes = [styles.wrap, tone === 'success' ? styles.success : '', tone === 'warn' ? styles.warn : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={classes}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={label ? `${label}（${pct}%）` : `已完成 ${pct}%`}
      aria-label={ariaLabel ?? (label ? `进度 ${label}` : '进度')}
      title={title}
      style={{ width: size, height: size }}
      data-testid="ring-progress"
    >
      <svg className={styles.svg} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle className={styles.track} cx="24" cy="24" r={r} fill="none" strokeWidth={strokeWidth} />
        <circle
          className={styles.indicator}
          cx="24"
          cy="24"
          r={r}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={c}
          strokeDashoffset={offset}
          data-testid="ring-indicator"
        />
      </svg>
      <span className={styles.label} aria-hidden="true" style={{ fontSize: size <= 36 ? 10 : size <= 48 ? 11 : 12 }}>
        {text}
      </span>
    </span>
  );
}
