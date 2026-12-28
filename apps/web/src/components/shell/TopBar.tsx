import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useProgressStore } from '../../stores/progress';
import { useSessionStore } from '../../stores/session';
import { toast } from '../../stores/toast';
import { useUiStore } from '../../stores/ui';
import { Icon } from '../Icon';
import { RingProgress } from '../RingProgress';
import { ThemeSwitcher } from './ThemeSwitcher';
import styles from './Shell.module.css';

/** 长按隐藏进度所需毫秒数（05 §3.1）。 */
export const LONG_PRESS_MS = 600;

function initialsOf(name: string | undefined | null): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '我';
  return Array.from(trimmed).slice(0, 2).join('').toUpperCase();
}

/** 顶部栏（56px）：Logo · 搜索 · 今日圆环 n/150（长按隐藏）· 头像菜单。 */
export function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSessionStore((s) => s.user);
  const settings = useSessionStore((s) => s.settings);
  const answered = useProgressStore((s) => s.answered);
  const cap = useProgressStore((s) => s.cap);
  const openLeftDrawer = useUiStore((s) => s.openLeftDrawer);
  const openRightDrawer = useUiStore((s) => s.openRightDrawer);

  /* ---------------- 搜索框 ---------------- */
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (location.pathname === '/search') {
      const q = new URLSearchParams(location.search).get('q');
      setQuery(q ?? '');
    }
  }, [location.pathname, location.search]);

  const onSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = query.trim();
    if (!q) {
      navigate('/search');
      return;
    }
    // 记录搜索词：失败不阻塞跳转（05 §7）。带上 searchLogged 标记，避免 SearchPage 重复上报。
    void api.logSearch(q).catch(() => undefined);
    navigate(`/search?q=${encodeURIComponent(q)}`, { state: { searchLogged: true } });
  };

  /* ---------------- 今日圆环 ---------------- */
  useEffect(() => {
    let alive = true;
    api
      .getStatsToday()
      .then((stats) => {
        if (alive) useProgressStore.getState().setProgress(stats.answered, stats.cap);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const showProgress = settings?.showProgress !== false;
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const clearPressTimer = useCallback(() => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }, []);

  useEffect(() => () => clearPressTimer(), [clearPressTimer]);

  const hideProgress = useCallback(async () => {
    try {
      await useSessionStore.getState().patchSettings({ showProgress: false });
      toast('已隐藏今日进度，可在「设置」中重新开启', 'info');
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : '隐藏失败，请稍后重试', 'error');
    }
  }, []);

  const onRingPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== undefined && event.button !== 0) return;
    clearPressTimer();
    longPressed.current = false;
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      longPressed.current = true;
      void hideProgress();
    }, LONG_PRESS_MS);
  };

  const onRingClick = () => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    navigate('/');
  };

  /* ---------------- 头像菜单 ---------------- */
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const avatarBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocDown = (event: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onDocKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        avatarBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onDocKey);
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [menuOpen]);

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = items[(current + delta + items.length) % items.length];
    next.focus();
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    await useSessionStore.getState().logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className={styles.topbar} data-testid="top-bar">
      <Link to="/" className={styles.topBrand} aria-label="CPA 刷题首页">
        <span className={styles.brandMark} aria-hidden="true">
          <Icon name="logo" size={20} />
        </span>
        <span className={styles.brandText}>CPA 刷题</span>
      </Link>

      <button
        type="button"
        className={`${styles.iconBtn} ${styles.onlyTablet}`}
        aria-label="打开学科导航"
        onClick={openLeftDrawer}
      >
        <Icon name="menu" size={22} />
      </button>

      <form className={styles.searchForm} role="search" onSubmit={onSearchSubmit}>
        <input
          type="search"
          className={styles.searchInput}
          placeholder="搜索知识点 / 题目"
          aria-label="搜索知识点或题目"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          enterKeyHint="search"
          autoComplete="off"
          data-testid="topbar-search-input"
        />
        <button type="submit" className={styles.searchBtn} aria-label="搜索">
          <Icon name="search" size={20} />
        </button>
      </form>

      <div className={styles.topActions}>
        {showProgress ? (
          <button
            type="button"
            className={styles.ringBtn}
            data-testid="today-ring"
            aria-label={`今日进度 ${answered}/${cap}，点击前往今日刷题，长按隐藏进度`}
            title="今日进度 · 长按 600ms 隐藏"
            onClick={onRingClick}
            onPointerDown={onRingPointerDown}
            onPointerUp={clearPressTimer}
            onPointerLeave={clearPressTimer}
            onPointerCancel={clearPressTimer}
            onContextMenu={(event) => event.preventDefault()}
          >
            <RingProgress value={cap > 0 ? answered / cap : 0} size={34} strokeWidth={4} ariaLabel="今日进度圆环" />
            <span className={styles.ringText} aria-hidden="true">
              {answered}/{cap}
            </span>
          </button>
        ) : null}

        <button
          type="button"
          className={styles.iconBtn}
          aria-label="打开学习面板"
          onClick={openRightDrawer}
          data-testid="open-right-panel"
        >
          <Icon name="panel" size={20} />
        </button>

        <ThemeSwitcher />

        {user ? (
          <div className={styles.menuWrap} ref={menuWrapRef}>
            <button
              ref={avatarBtnRef}
              type="button"
              className={styles.avatarBtn}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`账号菜单：${user.displayName}`}
              onClick={() => setMenuOpen((v) => !v)}
              data-testid="avatar-button"
            >
              {initialsOf(user.displayName)}
            </button>
            {menuOpen ? (
              <div
                ref={menuRef}
                role="menu"
                aria-label="账号菜单"
                className={styles.menu}
                onKeyDown={onMenuKeyDown}
                data-testid="avatar-menu"
              >
                <div className={styles.menuMeta}>
                  {user.displayName}
                  <br />
                  {user.email}
                </div>
                <div className={styles.menuDivider} />
                <Link
                  to="/settings"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => setMenuOpen(false)}
                >
                  <Icon name="settings" size={18} />
                  <span>设置</span>
                </Link>
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => void handleLogout()}>
                  <Icon name="logout" size={18} />
                  <span>退出登录</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <Link to="/login" className={styles.menuItem} style={{ width: 'auto' }}>
            <Icon name="user" size={18} />
            <span>登录</span>
          </Link>
        )}
      </div>
    </header>
  );
}
