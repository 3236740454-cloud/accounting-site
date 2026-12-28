import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import type { DemoState } from './Button';
import styles from './Chip.module.css';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export type TagTone = 'neutral' | 'accent' | 'success' | 'warn' | 'danger' | 'info';

export interface ChipProps {
  children: ReactNode;
  active?: boolean;
  /** 传 onClick 时渲染为 <button>（键盘可达）。 */
  onClick?: () => void;
  tone?: TagTone;
  disabled?: boolean;
  title?: string;
  className?: string;
  demoState?: DemoState;
  'aria-label'?: string;
}

/** 轻量标签（静态）或可点击筛选 chip（交互）。 */
export function Chip({
  children,
  active = false,
  onClick,
  tone = 'neutral',
  disabled = false,
  title,
  className,
  demoState,
  'aria-label': ariaLabel,
}: ChipProps) {
  const classes = cx(
    styles.chip,
    onClick && styles.interactive,
    onClick && tone !== 'neutral' && styles[`tone-${tone}`],
    active && styles.active,
    !onClick && styles[`tone-${tone}`],
    className,
  );
  if (onClick) {
    const props: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown> = {
      type: 'button',
      onClick,
      'aria-pressed': active,
      disabled,
      title,
      className: classes,
      'data-state': demoState,
    };
    if (ariaLabel) props['aria-label'] = ariaLabel;
    return <button {...props}>{children}</button>;
  }
  const spanProps: HTMLAttributes<HTMLSpanElement> = { className: classes, title };
  return <span {...spanProps}>{children}</span>;
}

export interface TagProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'className'> {
  children: ReactNode;
  tone?: TagTone;
  className?: string;
}

/** 静态标签（置信度徽标、学科标签等）。 */
export function Tag({ children, tone = 'neutral', className, ...rest }: TagProps) {
  return (
    <span className={cx(styles.chip, styles[`tone-${tone}`], className)} {...rest}>
      {children}
    </span>
  );
}
