import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import styles from './Overlay.module.css';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return [];
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

/** 弹层公共行为：打开时聚焦面板、Tab 焦点陷阱、Esc / 遮罩关闭、关闭后还原焦点与滚动。 */
function useOverlay(open: boolean, onClose: () => void, panelRef: React.RefObject<HTMLDivElement | null>) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel) panel.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusable(panelRef.current);
      if (items.length === 0) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey) {
        if (active === first || !panelRef.current?.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [open, panelRef]);
}

interface OverlayBaseProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  'data-testid'?: string;
}

function OverlayFrame({
  open,
  onClose,
  title,
  children,
  footer,
  panelClass,
  backdropClass,
  testId,
  bodyTestId,
}: OverlayBaseProps & { panelClass: string; backdropClass: string; testId: string; bodyTestId: string }) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useOverlay(open, onClose, panelRef);

  const onBackdropClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) onClose();
    },
    [onClose],
  );

  if (!open) return null;
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className={backdropClass} onMouseDown={onBackdropClick} data-testid={`${testId}-backdrop`}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`${styles.panel} ${panelClass}`}
        data-testid={testId}
      >
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <button type="button" className={styles.closeBtn} aria-label="关闭" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className={styles.body} data-testid={bodyTestId}>
          {children}
        </div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface DrawerProps extends OverlayBaseProps {
  side?: 'left' | 'right' | 'bottom';
}

/** 侧边抽屉 / 底部 Sheet：焦点陷阱、Esc 关闭、遮罩点击关闭。 */
export function Drawer({ side = 'left', ...rest }: DrawerProps) {
  const panelClass =
    side === 'left' ? styles.sideLeft : side === 'right' ? styles.sideRight : `${styles.sideBottom} ${styles.sheetBody}`;
  return (
    <OverlayFrame
      {...rest}
      panelClass={panelClass}
      backdropClass={styles.backdrop}
      testId={rest['data-testid'] ?? 'drawer'}
      bodyTestId="drawer-body"
    />
  );
}

/** Modal（确认框/详情）：与 Drawer 相同的焦点陷阱与关闭语义。 */
export function Modal(rest: OverlayBaseProps) {
  return (
    <OverlayFrame
      {...rest}
      panelClass={styles.modalPanel}
      backdropClass={`${styles.backdrop} ${styles.backdropModal}`}
      testId={rest['data-testid'] ?? 'modal'}
      bodyTestId="modal-body"
    />
  );
}

export type SheetProps = DrawerProps;
/** Sheet 是 Drawer 的底部变体别名。 */
export function Sheet(props: SheetProps) {
  return <Drawer {...props} side="bottom" />;
}
