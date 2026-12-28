import { useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import styles from './Tabs.module.css';

export interface TabItem {
  id: string;
  label: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  /** 当前选中项的 id。 */
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * 横向 Tabs（05 §9）：
 * - role=tablist / role=tab + aria-selected + roving tabindex；
 * - 键盘 ← → 切换并聚焦，Home / End 跳到首尾；
 * - 可横向滚动（overflow-x auto），触控目标手机端 44px。
 */
export function Tabs({ items, value, onChange, ariaLabel = '标签页', className, 'data-testid': testId }: TabsProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusAndSelect = useCallback(
    (index: number) => {
      const enabled = items.filter((item) => !item.disabled);
      if (enabled.length === 0) return;
      const wrapped = enabled[(index + enabled.length) % enabled.length];
      onChange(wrapped.id);
      const el = tabRefs.current[wrapped.id];
      if (el) {
        el.focus();
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
    },
    [items, onChange],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabled = items.filter((item) => !item.disabled);
    const currentEnabledIndex = enabled.findIndex((item) => item.id === items[index].id);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        focusAndSelect(currentEnabledIndex + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        focusAndSelect(currentEnabledIndex - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAndSelect(0);
        break;
      case 'End':
        event.preventDefault();
        focusAndSelect(enabled.length - 1);
        break;
      default:
        break;
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={[styles.tablist, className ?? ''].filter(Boolean).join(' ')}
      data-testid={testId ?? 'tabs'}
    >
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`panel-${item.id}`}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            className={styles.tab}
            data-testid={`tab-${item.id}`}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== null ? <span className={styles.badge}>{item.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
