import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

/** 设计系统页用来静态展示的强制状态（真实交互状态由伪类驱动）。 */
export type DemoState =
  | 'default'
  | 'hover'
  | 'active'
  | 'focus-visible'
  | 'disabled'
  | 'loading'
  | 'error'
  | 'empty';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 加载中：禁用交互、aria-busy、保留文案并显示 spinner。 */
  loading?: boolean;
  /** 错误态视觉（校验失败等）。 */
  error?: boolean;
  /** 占满整行。 */
  block?: boolean;
  /** 仅 /design-system 使用：强制展示某个状态。 */
  demoState?: DemoState;
  disabled?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  children?: ReactNode;
}

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    error = false,
    block = false,
    demoState,
    disabled = false,
    iconLeft,
    iconRight,
    children,
    className,
    type = 'button',
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;
  const dataState = demoState ?? (error ? 'error' : undefined);
  const ariaBusy = loading || demoState === 'loading' ? true : undefined;

  return (
    <button
      ref={ref}
      type={type}
      className={cx(styles.btn, styles[variant], size !== 'md' && styles[size], block && styles.block, className)}
      disabled={isDisabled}
      aria-busy={ariaBusy}
      data-state={dataState}
      data-variant={variant}
      {...rest}
    >
      {loading || demoState === 'loading' ? <span className={styles.spinner} aria-hidden="true" /> : iconLeft}
      {children != null ? <span className={styles.label}>{children}</span> : null}
      {!loading && iconRight}
    </button>
  );
});
