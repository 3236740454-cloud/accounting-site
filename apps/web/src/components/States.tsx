import type { CSSProperties, ReactNode } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import styles from './States.module.css';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ---------------- EmptyState ---------------- */

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
  'data-testid'?: string;
}

/** 空态：说明文案 + 可选主行动（05 §9）。 */
export function EmptyState({
  title,
  description,
  icon = 'info',
  action,
  compact = false,
  className,
  'data-testid': testId,
}: EmptyStateProps) {
  return (
    <div
      className={cx(styles.state, compact && styles.compact, className)}
      data-testid={testId ?? 'empty-state'}
      role="status"
    >
      <span className={styles.icon} aria-hidden="true">
        <Icon name={icon} size={compact ? 20 : 28} />
      </span>
      <p className={styles.title}>{title}</p>
      {description ? <p className={styles.desc}>{description}</p> : null}
      {action ? <div className={styles.actions}>{action}</div> : null}
    </div>
  );
}

/* ---------------- ErrorState ---------------- */

export interface ErrorStateProps {
  title?: string;
  message?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
  'data-testid'?: string;
}

/** 错误态：必带说明文案与重试（05 §9）。 */
export function ErrorState({
  title = '出了点问题',
  message,
  onRetry,
  retryLabel = '重试',
  action,
  compact = false,
  className,
  'data-testid': testId,
}: ErrorStateProps) {
  return (
    <div
      className={cx(styles.state, styles.error, compact && styles.compact, className)}
      role="alert"
      data-testid={testId ?? 'error-state'}
    >
      <span className={styles.icon} aria-hidden="true">
        <Icon name="alert" size={compact ? 20 : 28} />
      </span>
      <p className={styles.title}>{title}</p>
      {message ? <p className={styles.desc}>{message}</p> : null}
      {onRetry || action ? (
        <div className={styles.actions}>
          {onRetry ? (
            <Button variant="secondary" size={compact ? 'sm' : 'md'} onClick={onRetry} iconLeft={<Icon name="refresh" size={16} />}>
              {retryLabel}
            </Button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- Skeleton ---------------- */

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  lines?: number;
  className?: string;
  style?: CSSProperties;
  'data-testid'?: string;
}

/** 骨架占位：装饰性（aria-hidden），支持多行。 */
export function Skeleton({ width = '100%', height = 16, radius, lines, className, style, 'data-testid': testId }: SkeletonProps) {
  if (lines && lines > 1) {
    return (
      <span className={cx(styles.lines, className)} aria-hidden="true" data-testid={testId ?? 'skeleton'}>
        {Array.from({ length: lines }, (_, i) => (
          <span
            key={i}
            className={styles.skeleton}
            style={{
              width: i === lines - 1 ? '70%' : typeof width === 'number' ? `${width}px` : width,
              height: typeof height === 'number' ? `${height}px` : height,
              borderRadius: radius !== undefined ? (typeof radius === 'number' ? `${radius}px` : radius) : undefined,
            }}
          />
        ))}
      </span>
    );
  }
  return (
    <span
      className={cx(styles.skeleton, className)}
      aria-hidden="true"
      data-testid={testId ?? 'skeleton'}
      style={{
        width: typeof width === 'number' ? `${width}px` : width,
        height: typeof height === 'number' ? `${height}px` : height,
        borderRadius: radius !== undefined ? (typeof radius === 'number' ? `${radius}px` : radius) : undefined,
        ...style,
      }}
    />
  );
}
