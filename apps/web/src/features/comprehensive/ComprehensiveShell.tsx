import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { COMPREHENSIVE_TABS, type ComprehensiveTabId } from './tabs';
import { useComprehensiveData } from './useComprehensiveData';
import type { ComprehensiveApi, ContentStateLike } from './types';
import { OverviewTab } from './tabs/OverviewTab';
import { RouteTab } from './tabs/RouteTab';
import { AnchorsTab } from './tabs/AnchorsTab';
import { RadarTab } from './tabs/RadarTab';
import { TasksTab } from './tabs/TasksTab';
import { WeeklyTab } from './tabs/WeeklyTab';
import { CodexTab } from './tabs/CodexTab';
import styles from './comprehensive.module.css';

export interface ComprehensiveShellProps {
  /** 来自 useContent()（left-nav 并行实现的骨架）或 mockContentState。 */
  content: ContentStateLike;
  /** lib/api.ts 的 api（或 mockApi）。 */
  api: ComprehensiveApi;
  /** 初始 tab（来自 URL ?tab= / #hash）；默认 overview。 */
  initialTab?: ComprehensiveTabId;
  /** 强制 2D 列表模式（URL ?mode=list）。 */
  forceList?: boolean;
  /** 是否为 mock 演示数据（显示提示条）。 */
  isMock?: boolean;
  /** tab 切换回调（页面用来同步 URL ?tab=）。不传则仅在组件内切。 */
  onTabChange?: (tab: ComprehensiveTabId) => void;
  /** 3D/2D 切换回调（页面用来同步 URL ?mode=list）。不传则仅在组件内切。 */
  onListModeChange?: (listMode: boolean) => void;
  /** 测试注入点：WebGL 检测 / 低端设备判定 / prefers-reduced-motion。 */
  detectWebGL?: () => boolean;
  isLowEnd?: () => boolean;
  reducedMotion?: boolean;
}

/**
 * 综合素质 7 个 tab 的纯 UI 外壳：不依赖路由，可在测试里直接注入 mock 的 content + api。
 * 页面（ComprehensivePage）负责 URL 同步与真实 useContent()/api 的接线。
 */
export function ComprehensiveShell({
  content,
  api,
  initialTab = 'overview',
  forceList = false,
  isMock = false,
  onTabChange,
  onListModeChange,
  detectWebGL,
  isLowEnd,
  reducedMotion,
}: ComprehensiveShellProps) {
  const [tab, setTabState] = useState<ComprehensiveTabId>(initialTab);
  const [listMode, setListModeState] = useState(forceList);
  const [selectedKpId, setSelectedKpId] = useState<string | null>(null);
  const data = useComprehensiveData(api);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // URL 驱动的初始 tab / mode 变化时同步（用户点击导致的 prop 变化与内部状态一致，不会反复触发）。
  useEffect(() => {
    setTabState(initialTab);
  }, [initialTab]);
  useEffect(() => {
    setListModeState(forceList);
  }, [forceList]);

  const activate = useCallback(
    (next: ComprehensiveTabId) => {
      setTabState(next);
      onTabChange?.(next);
    },
    [onTabChange],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      const last = COMPREHENSIVE_TABS.length - 1;
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = index === last ? 0 : index + 1;
      else if (event.key === 'ArrowLeft') nextIndex = index === 0 ? last : index - 1;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = last;
      if (nextIndex < 0) return;
      if (!COMPREHENSIVE_TABS[nextIndex]) return;
      event.preventDefault();
      activate(COMPREHENSIVE_TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    },
    [activate],
  );

  const handleListModeChange = useCallback(
    (next: boolean) => {
      setListModeState(next);
      onListModeChange?.(next);
    },
    [onListModeChange],
  );

  const shared = { content, data };
  let panel: ReactNode;
  switch (tab) {
    case 'route':
      panel = <RouteTab {...shared} />;
      break;
    case 'anchors':
      panel = <AnchorsTab {...shared} />;
      break;
    case 'radar':
      panel = <RadarTab {...shared} />;
      break;
    case 'tasks':
      panel = <TasksTab {...shared} />;
      break;
    case 'weekly':
      panel = <WeeklyTab {...shared} />;
      break;
    case 'codex':
      panel = <CodexTab {...shared} />;
      break;
    case 'overview':
    default:
      panel = (
        <OverviewTab
          {...shared}
          listMode={listMode}
          onListModeChange={handleListModeChange}
          selectedKpId={selectedKpId}
          onSelect={setSelectedKpId}
          detectWebGL={detectWebGL}
          isLowEnd={isLowEnd}
          reducedMotion={reducedMotion}
        />
      );
      break;
  }

  return (
    <section className={styles.page} data-testid="comprehensive-page">
      <header className={styles.header}>
        <h1 className={styles.title}>综合素质</h1>
        <p className={styles.subtitle}>
          7 个视角看综合素质：3D 知识球、学习路线、现实锚点、记忆雷达、任务台、复盘周报与图鉴。
        </p>
      </header>

      {isMock ? (
        <p className={styles.mockNote} role="note" data-testid="mock-note">
          演示数据（?mock=1）：以下内容来自本地 mock 种子，不代表真实学习记录。
        </p>
      ) : null}

      <div className={styles.tabBar} role="tablist" aria-label="综合素质视图">
        {COMPREHENSIVE_TABS.map((item, index) => {
          const active = item.id === tab;
          return (
            <button
              key={item.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              id={`comprehensive-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="comprehensive-panel"
              tabIndex={active ? 0 : -1}
              className={`${styles.tab} ${active ? styles.tabActive : ''}`}
              data-testid={`tab-${item.id}`}
              onClick={() => activate(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="comprehensive-panel"
        aria-labelledby={`comprehensive-tab-${tab}`}
        tabIndex={0}
        className={styles.panel}
        data-testid={`panel-${tab}`}
      >
        {panel}
      </div>
    </section>
  );
}

export default ComprehensiveShell;
