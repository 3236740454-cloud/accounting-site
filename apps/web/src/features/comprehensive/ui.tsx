import type { ReactNode } from 'react';
import styles from './comprehensive.module.css';

export function EmptyState({
  title,
  description,
  testId = 'empty-state',
}: {
  title: string;
  description?: string;
  testId?: string;
}) {
  return (
    <div className={styles.empty} data-testid={testId} role="status">
      <p className={styles.emptyTitle}>{title}</p>
      {description ? <p className={styles.emptyDesc}>{description}</p> : null}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  testId = 'error-state',
}: {
  message: string;
  onRetry?: () => void;
  testId?: string;
}) {
  return (
    <div className={styles.errorState} data-testid={testId} role="alert">
      <p className={styles.errorText}>数据加载失败：{message}</p>
      {onRetry ? (
        <button type="button" className={`${styles.button} ${styles.buttonSmall}`} onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <p className={styles.notice} role="alert" data-testid="error-notice">
      部分数据加载失败：{message}
    </p>
  );
}

export function LoadingBlock({ label = '加载中…' }: { label?: string }) {
  return (
    <div className={styles.loading} role="status" data-testid="loading">
      {label}
    </div>
  );
}

export function SectionHeader({
  title,
  description,
  aside,
}: {
  title: string;
  description?: string;
  aside?: ReactNode;
}) {
  return (
    <div className={styles.sectionHeader}>
      <div>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {description ? <p className={styles.sectionDesc}>{description}</p> : null}
      </div>
      {aside}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className={styles.statCard}>
      <p className={styles.statLabel}>{label}</p>
      <p className={styles.statValue}>{value}</p>
      {hint ? <p className={styles.statHint}>{hint}</p> : null}
    </div>
  );
}

export function ProgressBar({
  value,
  label,
  valueLabel,
}: {
  value: number;
  label: string;
  valueLabel?: string;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className={styles.progress}>
      <div className={styles.progressMeta}>
        <span>{label}</span>
        <span>{valueLabel ?? `${Math.round(pct * 100)}%`}</span>
      </div>
      <div
        className={styles.progressTrack}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct * 100)}
      >
        <div className={styles.progressFill} style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

export function Badge({
  children,
  tone = 'default',
}: {
  children: ReactNode;
  tone?: 'default' | 'accent' | 'success' | 'warn' | 'danger';
}) {
  const toneClass =
    tone === 'accent'
      ? styles.badgeAccent
      : tone === 'success'
        ? styles.badgeSuccess
        : tone === 'warn'
          ? styles.badgeWarn
          : tone === 'danger'
            ? styles.badgeDanger
            : '';
  return <span className={`${styles.badge} ${toneClass}`}>{children}</span>;
}
