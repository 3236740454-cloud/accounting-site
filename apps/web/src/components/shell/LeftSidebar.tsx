import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { KnowledgePointDTO } from '@accounting/contracts';
import { COMPREHENSIVE_TABS } from '../../features/comprehensive';
import {
  buildAccountingChapters,
  parseAccountingView,
  type AccountingTrackView,
} from '../../features/subjects/trackView';
import { useContent } from '../../lib/content';
import { useUiStore } from '../../stores/ui';
import { Icon, type IconName } from '../Icon';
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

interface ToolLink {
  key: string;
  to: string;
  label: string;
  icon: IconName;
  isActive: (pathname: string) => boolean;
}

/** 工具区（08 §5.1）：复盘 / 费曼 / 专业，与学科同级。 */
export const SIDEBAR_TOOLS: ToolLink[] = [
  {
    key: 'insights',
    to: '/insights',
    label: '复盘',
    icon: 'chart',
    isActive: (p) => p === '/insights' || p.startsWith('/insights/'),
  },
  {
    key: 'feynman',
    to: '/feynman',
    label: '费曼',
    icon: 'mic',
    isActive: (p) => p === '/feynman' || p.startsWith('/feynman/'),
  },
  {
    key: 'kb',
    to: '/kb',
    label: '专业',
    icon: 'library',
    isActive: (p) => p === '/kb' || p.startsWith('/kb/'),
  },
];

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
    view: parseAccountingView(new URLSearchParams(location.search).get('view')),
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
  const { location, subjectId, isComprehensive, activeKp, activeTab, view } = useCurrentSubject();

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

  /* 会计学三视图（docs/09 §4）：侧栏章节树与学科页使用同一视图（?view=） */
  const accountingChapters = useMemo(() => {
    if (subjectId !== 'accounting' || !index || !snapshot) return null;
    const subjectKps = Object.values(snapshot.kps ?? {}).filter((kp) => kp.subject === 'accounting');
    const byChapter = new Map<string, KnowledgePointDTO[]>();
    for (const kp of subjectKps) {
      const list = byChapter.get(kp.chapterId) ?? [];
      list.push(kp);
      byChapter.set(kp.chapterId, list);
    }
    return buildAccountingChapters(index.chapters, byChapter, view as AccountingTrackView);
  }, [subjectId, index, snapshot, view]);

  const displayChapters = useMemo(() => {
    if (accountingChapters) {
      return accountingChapters.map((t) => ({
        chapter: t.chapter,
        kps: t.kps.map((kp) => ({ id: kp.id, title: kp.title })),
      }));
    }
    return chapters.map((chapter) => ({
      chapter,
      kps: chapter.kpIds.map((id) => ({ id, title: snapshot?.kps?.[id]?.title ?? id })),
    }));
  }, [accountingChapters, chapters, snapshot]);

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
      )}

      <div className={styles.sidebarDivider} aria-hidden="true" />

      <nav className={styles.sidebarSection} aria-label="工具" data-testid="sidebar-tools">
        {SIDEBAR_TOOLS.map((tool) => {
          const active = tool.isActive(location.pathname);
          return (
            <Link
              key={tool.key}
              to={tool.to}
              className={styles.navItem}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? tool.label : undefined}
              onClick={onNavigate}
              data-testid={`sidebar-tool-${tool.key}`}
            >
              <span className={styles.navIcon} aria-hidden="true">
                <Icon name={tool.icon} size={18} />
              </span>
              <span className={styles.navLabel}>{tool.label}</span>
            </Link>
          );
        })}
      </nav>

      {snapshot ? (
        <>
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
              index && displayChapters.length > 0 ? (
                <nav aria-label="章节树">
                  {displayChapters.map(({ chapter, kps: chapterKps }, chapterIndex) => (
                    <details key={chapter.id} className={styles.chapter} open={chapterIndex === 0}>
                      <summary className={styles.chapterSummary}>
                        <span className={styles.chapterChev} aria-hidden="true">
                          <Icon name="chevron-right" size={16} />
                        </span>
                        <span className={styles.chapterTitle}>{chapter.title}</span>
                        <span className={styles.chapterCount}>{chapterKps.length}</span>
                      </summary>
                      <ul className={styles.kpList}>
                        {chapterKps.map((kp) => {
                          const isActive = activeKp === kp.id;
                          const to =
                            subjectId === 'accounting'
                              ? `/subjects/accounting?view=${view}&kp=${encodeURIComponent(kp.id)}#chapter-${encodeURIComponent(chapter.id)}`
                              : `/subjects/${encodeURIComponent(subjectId)}?kp=${encodeURIComponent(kp.id)}#chapter-${encodeURIComponent(chapter.id)}`;
                          return (
                            <li key={kp.id}>
                              <Link
                                to={to}
                                className={`${styles.kpItem} ${styles.navSubItem}`}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={onNavigate}
                              >
                                {kp.title}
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
      ) : null}
    </div>
  );
}
