import { useToastStore } from '../stores/toast';
import styles from './Toast.module.css';

const TONE_LABEL: Record<string, string> = {
  info: '提示',
  success: '成功',
  error: '错误',
  warn: '注意',
};

/** 全局 Toast 视口：挂在 App 根部，aria-live="polite"，3s 自动消失（stores/toast 定时）。 */
export function ToastViewport() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className={styles.viewport} aria-live="polite" aria-atomic="false" data-testid="toast-viewport">
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.tone]}`} role="status" data-tone={t.tone} data-testid="toast">
          <span className="sr-only">{TONE_LABEL[t.tone] ?? '提示'}：</span>
          <span>{t.message}</span>
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            aria-label="关闭提示"
            style={{
              marginLeft: 'auto',
              minWidth: 44,
              minHeight: 44,
              flex: 'none',
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 18,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
