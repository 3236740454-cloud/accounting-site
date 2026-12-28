import { useCallback, useEffect, useRef, useState } from 'react';
import { THEMES, themeById, useThemeStore, type ThemeId } from '../../stores/theme';
import { Icon } from '../Icon';
import styles from './Shell.module.css';

/**
 * 右上角主题切换器（南哥 2026-12-28）：四套主题 A/B/C/D 随时换。
 * 按钮 → 弹出菜单（WAI-ARIA menu + menuitemradio），↑↓/Home/End 移动，Esc 关闭并回到按钮。
 */
export function ThemeSwitcher() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const current = themeById(theme);

  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onDocKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onDocKey);
    // 打开时把焦点放到当前选中的主题上。
    menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [open, close]);

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  };

  const choose = (id: ThemeId) => {
    setTheme(id);
    close(true);
  };

  return (
    <div className={styles.themeWrap} ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className={styles.themeBtn}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`切换主题（当前：${current.name}）`}
        title="切换主题"
        data-testid="theme-switcher"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="palette" size={20} />
        <span className={styles.themeBtnLabel} aria-hidden="true">
          {current.name}
        </span>
        <Icon name="chevron-down" size={13} className={styles.themeBtnChev} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="选择主题"
          className={styles.themeMenu}
          data-testid="theme-menu"
          onKeyDown={onMenuKeyDown}
        >
          <div className={styles.themeMenuHead}>主题 · 随时可换</div>
          {THEMES.map((t) => {
            const checked = t.id === theme;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                className={styles.themeOption}
                data-testid={`theme-option-${t.id}`}
                onClick={() => choose(t.id)}
              >
                <span className={styles.themeSwatch} aria-hidden="true">
                  <span style={{ background: t.swatch[0] }} />
                  <span style={{ background: t.swatch[1] }} />
                  <span style={{ background: t.swatch[2] }} />
                </span>
                <span className={styles.themeInfo}>
                  <span className={styles.themeName}>
                    {t.name}
                    <span className={styles.themeLatin}>{t.latin}</span>
                  </span>
                  <span className={styles.themeHint}>{t.hint}</span>
                </span>
                {checked ? (
                  <span className={styles.themeCheck} aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
