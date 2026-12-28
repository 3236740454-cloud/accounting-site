import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { RightPanel } from '../../features/right-panel/RightPanel';
import { useUiStore } from '../../stores/ui';
import { Drawer } from '../Overlay';
import { LeftSidebar } from './LeftSidebar';
import { MobileTabBar } from './MobileTabBar';
import { TopBar } from './TopBar';
import { DESKTOP_QUERY, useMediaQuery } from './useMediaQuery';
import styles from './Shell.module.css';

/**
 * 已登录主壳（05 §3）：
 * - TopBar 56px 固定顶部；
 * - ≥1024：LeftSidebar（52/264px，可折叠 56px）+ main + RightPanel（300px sticky）；
 * - <1024：LeftSidebar/RightPanel 改走 Drawer（左侧由 TopBar 汉堡 / 学科页 ☰ 打开，右侧由 TopBar 面板按钮打开）；
 * - 手机底部 4 tab。
 */
export function AppShell() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY, true);
  const location = useLocation();
  const leftCollapsed = useUiStore((s) => s.leftCollapsed);
  const leftDrawerOpen = useUiStore((s) => s.leftDrawerOpen);
  const rightDrawerOpen = useUiStore((s) => s.rightDrawerOpen);
  const closeLeftDrawer = useUiStore((s) => s.closeLeftDrawer);
  const closeRightDrawer = useUiStore((s) => s.closeRightDrawer);
  const closeDrawers = useUiStore((s) => s.closeDrawers);

  // 路由变化时关闭抽屉
  useEffect(() => {
    closeDrawers();
  }, [location.pathname, location.search, location.hash, closeDrawers]);

  // 宽度跨过桌面断点时关闭抽屉
  useEffect(() => {
    if (isDesktop) closeDrawers();
  }, [isDesktop, closeDrawers]);

  return (
    <div className={styles.shell} data-testid="app-shell">
      <a href="#main-content" className={styles.skipLink}>
        跳到主要内容
      </a>
      <TopBar />
      <div className={styles.body}>
        {isDesktop ? (
          <aside
            className={`${styles.left} ${leftCollapsed ? styles.leftCollapsed : ''}`}
            aria-label="学科导航侧栏"
            data-testid="left-sidebar-aside"
          >
            <LeftSidebar collapsed={leftCollapsed} />
          </aside>
        ) : null}

        <main id="main-content" className={styles.main} tabIndex={-1} data-testid="main-content">
          <Outlet />
        </main>

        {isDesktop ? <RightPanel /> : null}
      </div>

      <MobileTabBar />

      {!isDesktop ? (
        <>
          <Drawer open={leftDrawerOpen} onClose={closeLeftDrawer} side="left" title="学科导航" data-testid="left-drawer">
            <LeftSidebar inDrawer onNavigate={closeLeftDrawer} />
          </Drawer>
          <Drawer open={rightDrawerOpen} onClose={closeRightDrawer} side="right" title="学习面板" data-testid="right-drawer">
            <RightPanel inDrawer />
          </Drawer>
        </>
      ) : null}
    </div>
  );
}

export default AppShell;
