import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { COMPREHENSIVE_TABS } from '../../features/comprehensive';
import { useContent } from '../../lib/content';
import { useUiStore } from '../../stores/ui';
import { Icon } from '../Icon';
import { ErrorState, Skeleton } from '../States';
import styles from './Shell.module.css';

export interface LeftSidebarProps {
  /** 桌面折叠为 56px 图标列。 */
  collapsed?: boolean;
  /** 在移动端抽屉内渲染：隐藏折叠按钮、去掉高度约束。 */
  inDrawer?: boolean;
  /** 点击导航项后的回调（抽屉内关闭抽屉）。 */
  onNavigate?: () => void;
}

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** 解析当前路由对应的学科：/subjects/:id → id；/subjects/comprehensive → 'comprehensive'。 */
function useCurrentSubject() {
  const location = useLocation();
  const match = /^\/subjects\/([^/]+)\/?$/.exec(location.pathname);
  const raw = match ? decodeURIComponent(match[1]) : null;
  return {
    location,
    subjectId: raw && raw !== 'comprehensive' ? raw : null,
    isComprehensive: raw === 'comprehensive',
    activeKp: new URLSearchParams(location.search).get('kp'),
    activeTab: new URLSearchParams(location.search).get('tab') ?? 'overview',
  };
}

/**
 * 左侧双层栏（05 §3.1）：
 * - 第一层：全部学科同级列表（来自内容库 subjects）；
 * - 第二层：当前学科的章节树（chapters → kpIds）或综合素质 7 个 tab 锚点；
 * - 折叠时只显示 56px 图标列；<1024 渲染进 Drawer 作为抽屉内容。
 */
export function LeftSidebar({ collapsed = false, inDrawer = false, onNavigate }: LeftSidebarProps) {
  const content = useContent();
  const { snapshot, status, error, reload } = content;
  const toggleLeftCollapsed = useUiStore((s) => s.toggleLeftCollapsed);
  const { subjectId, isComprehensive, activeKp, activeTab } = useCurrentSubject();

  const subjects = useMemo(() => {
    const list = [...(snapshot?.subjects ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    // 一级 5 项同级：若内容库的 subjects.json 暂缺 comprehensive，补一个同级入口兜底
    if (list.length > 0 && !list.some((s) => s.id === 'comprehensive')) {
      list.push({ id: 'comprehensive', title: '综合素质', order: 99, role: 'system' });
    }
    return list;
  }, [snapshot]);

  const index = subjectId ? snapshot?.indexes?.[subjectId] : undefined;
  const chapters = useMemo(() => {
    const list = index?.chapters ?? [];
    return [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [index]);

  const showCollapseBtn = !inDrawer;

  return (
    <div
      className={cx(styles.sidebar, collapsed && styles.collapsed)}
      data-testid="left-sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
    >
      <div className={styles.sidebarHead}>
        <p className={styles.sidebarTitle}>学科</p>
        {showCollapseBtn ? (
          <button
            type="button"
            className={styles.sidebarToggle}
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            aria-expanded={!collapsed}
            onClick={toggleLeftCollapsed}
            data-testid="sidebar-collapse-toggle"
          >
            <Icon name="sidebar" size={18} />
          </button>
        ) : null}
      </div>

      {!snapshot && (status === 'error' || status === 'idle' || status === 'loading') ? (
        status === 'error' ? (
          <ErrorState compact title="内容加载失败" message={error ?? '请稍后重试'} onRetry={reload} />
        ) : (
          <div data-testid="sidebar-skeleton">
            <Skeleton lines={6} height={18} />
          </div>
        )
      ) : (
        <>
          <nav className={styles.sidebarSection} aria-label="学科列表">
            {subjects.map((subject) => {
              const isSystem = subject.id === 'comprehensive' || subject.role === 'system';
              const active = isSystem ? isComprehensive : subjectId === subject.id;
              const to = isSystem ? '/subjects/comprehensive' : `/subjects/${encodeURIComponent(subject.id)}`;
              return (
                <Link
                  key={subject.id}
                  to={to}
                  className={styles.navItem}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? subject.title : undefined}
                  onClick={onNavigate}
                  data-testid={`sidebar-subject-${subject.id}`}
                >
                  <span className={styles.navIcon} aria-hidden="true">
                    <Icon name={isSystem ? 'spark' : 'book'} size={18} />
                  </span>
                  <span className={styles.navLabel}>{subject.title}</span>
                </Link>
              );
            })}
            {subjects.length === 0 && !snapshot ? (
              <p className={styles.secondaryHint}>暂无学科数据</p>
            ) : null}
          </nav>

          <div className={styles.sidebarDivider} aria-hidden="true" />

          <div className={styles.secondary} data-testid="sidebar-secondary">
            {isComprehensive ? (
              <nav className={styles.sidebarSection} aria-label="综合素质标签页">
                {COMPREHENSIVE_TABS.map((tab) => (
                  <Link
                    key={tab.id}
                    to={`/subjects/comprehensive?tab=${encodeURIComponent(tab.id)}`}
                    className={`${styles.navItem} ${styles.navSubItem}`}
                    aria-current={activeTab === tab.id ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    <span className={styles.navLabel}>{tab.label}</span>
                  </Link>
                ))}
              </nav>
            ) : subjectId ? (
              index && chapters.length > 0 ? (
                <nav aria-label="章节树">
                  {chapters.map((chapter, chapterIndex) => (
                    <details key={chapter.id} className={styles.chapter} open={chapterIndex === 0}>
                      <summary className={styles.chapterSummary}>
                        <span className={styles.chapterChev} aria-hidden="true">
                          <Icon name="chevron-right" size={16} />
                        </span>
                        <span className={styles.chapterTitle}>{chapter.title}</span>
                        <span className={styles.chapterCount}>{chapter.kpIds.length}</span>
                      </summary>
                      <ul className={styles.kpList}>
                        {chapter.kpIds.map((kpId) => {
                          const kp = snapshot?.kps?.[kpId];
                          const isActive = activeKp === kpId;
                          return (
                            <li key={kpId}>
                              <Link
                                to={`/subjects/${encodeURIComponent(subjectId)}?kp=${encodeURIComponent(kpId)}#chapter-${encodeURIComponent(chapter.id)}`}
                                className={`${styles.kpItem} ${styles.navSubItem}`}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={onNavigate}
                              >
                                {kp?.title ?? kpId}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  ))}
                </nav>
              ) : (
                <p className={styles.secondaryHint}>该学科暂无章节数据。</p>
              )
            ) : (
              <p className={styles.secondaryHint}>选择学科后，这里显示章节目录。</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
