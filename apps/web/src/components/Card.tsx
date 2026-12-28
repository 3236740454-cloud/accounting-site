import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import type { DemoState } from './Button';
import styles from './Card.module.css';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

interface CardBaseProps {
  selected?: boolean;
  /** 可点击卡片渲染为 <button>（可键盘聚焦、可回车触发）。 */
  clickable?: boolean;
  flat?: boolean;
  className?: string;
  children?: ReactNode;
}

export type CardProps = CardBaseProps &
  Omit<HTMLAttributes<HTMLDivElement> & ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'> & {
    demoState?: DemoState;
  };

export const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { selected = false, clickable = false, flat = false, className, children, demoState, ...rest },
  ref,
) {
  const classes = cx(styles.card, clickable && styles.interactive, selected && styles.selected, flat && styles.flat, className);
  if (clickable) {
    const buttonProps = rest as ButtonHTMLAttributes<HTMLButtonElement>;
    return (
      <button
        ref={ref as React.Ref<HTMLButtonElement>}
        type="button"
        className={classes}
        aria-pressed={selected ? true : undefined}
        data-state={demoState}
        {...buttonProps}
      >
        {children}
      </button>
    );
  }
  const divProps = rest as HTMLAttributes<HTMLDivElement>;
  return (
    <div ref={ref as React.Ref<HTMLDivElement>} className={classes} data-state={demoState} {...divProps}>
      {children}
    </div>
  );
});
