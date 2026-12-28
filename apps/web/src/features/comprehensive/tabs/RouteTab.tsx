import { useCallback, useMemo, useState } from 'react';
import { buildLearningRoute } from '../transforms';
import { readCheckedIds, writeCheckedIds } from '../storage';
import { EmptyState, ErrorNotice, ErrorState, LoadingBlock, ProgressBar, SectionHeader, StatCard } from '../ui';
import { formatPercent } from '../format';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

/**
 * 学习路线：章节 / KP 顺序来自 subjects/comprehensive/index.json（缺失时回退 KP.chapterId/order），
 * 「已掌握 / 已做」来自 /api/stats/questions 与 /api/queue/today（FSRS state）。
 * 本地勾选进度只存 localStorage（v1 无服务端进度接口）。
 */
export function RouteTab({ content, data }: TabProps) {
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => readCheckedIds());
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const pins = data.pins.data;
  const statsQuestions = data.statsQuestions.data;
  const todayQueue = data.todayQueue.data;

  const route = useMemo(
    () => buildLearningRoute(snapshot, pins, statsQuestions, checkedIds, todayQueue),
    [snapshot, pins, statsQuestions, checkedIds, todayQueue],
  );

  const toggle = useCallback((kpId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(kpId)) next.delete(kpId);
      else next.add(kpId);
      writeCheckedIds(next);
      return next;
    });
  }, []);

  if (content.status === 'loading') {
    return <LoadingBlock label="正在加载学习路线…" />;
  }
  if (content.status === 'error') {
    return (
      <ErrorState
        message={`综合素质知识点加载失败：${content.error ?? '未知错误'}`}
        onRetry={content.refresh}
      />
    );
  }
  if (route.totalKps === 0) {
    return (
      <div className={styles.section}>
        <EmptyState
          title="暂无可排路线的知识点"
          description="内容仓库还没有发布综合素质（comprehensive）知识点，学习路线为空。"
          testId="route-empty"
        />
      </div>
    );
  }

  const pinnedError = data.pins.status === 'error';
  const statsError = data.statsQuestions.status === 'error';

  return (
    <div className={styles.section}>
      <SectionHeader
        title="学习路线"
        description="按章节顺序推进：先勾选「已学」标记（存本机浏览器），再用答题记录点亮已做 / 已掌握。"
      />

      {pinnedError ? <ErrorNotice message={`图钉数据加载失败：${data.pins.error ?? '未知错误'}`} /> : null}
      {statsError ? (
        <ErrorNotice message={`答题统计加载失败：${data.statsQuestions.error ?? '未知错误'}（已做/正确率暂缺）`} />
      ) : null}

      <div className={styles.statGrid}>
        <StatCard label="本地勾选" value={`${route.checkedCount}/${route.totalKps}`} hint="存于本机浏览器（localStorage）" />
        <StatCard label="已钉选" value={String(route.pinnedCount)} hint="来自 /api/pins（targetType=kp）" />
        <StatCard label="已学 KP" value={String(route.learnedCount)} hint="来自 /api/queue/today items[].state（reps>0）" />
        <StatCard
          label="已掌握 KP"
          value={String(route.masteredCount)}
          hint="state=2 且 stability≥7 天"
        />
      </div>

      <div className={styles.card}>
        <div className={styles.progress}>
          <ProgressBar
            value={route.totalKps > 0 ? route.checkedCount / route.totalKps : 0}
            label="本地勾选进度"
            valueLabel={`本地勾选进度 ${formatPercent(route.totalKps > 0 ? route.checkedCount / route.totalKps : 0)}（${route.checkedCount}/${route.totalKps}）`}
          />
        </div>
        <p className={styles.sectionDesc}>勾选仅记录在本浏览器；服务端没有学习进度接口，刷新或换设备后勾选不会同步。</p>
      </div>

      <ol className={styles.chapterList} data-testid="route-chapters">
        {route.chapters.map((chapter, chapterIndex) => (
          <li key={chapter.chapterId} className={styles.chapterCard} data-testid={`route-chapter-${chapter.chapterId}`}>
            <div className={styles.chapterHeader}>
              <h3 className={styles.chapterTitle}>
                {chapterIndex + 1}. {chapter.title}
              </h3>
              <span className={styles.chapterMeta}>
                {chapter.kps.length} 个知识点 · 已勾选 {chapter.kps.filter((kp) => kp.checked).length}
              </span>
            </div>
            <ul className={styles.routeList}>
              {chapter.kps.map((kp) => (
                <li key={kp.kpId} className={styles.routeKp} data-testid={`route-kp-${kp.kpId}`}>
                  <label className={styles.routeLabel}>
                    <input
                      type="checkbox"
                      className={styles.routeCheckbox}
                      checked={kp.checked}
                      onChange={() => toggle(kp.kpId)}
                      data-testid={`route-check-${kp.kpId}`}
                      aria-label={`标记已学：${kp.title}`}
                    />
                  </label>
                  <div className={styles.routeBody}>
                    <div className={styles.routeKpTitle}>
                      <span className={kp.checked ? styles.routeKpTitleDone : undefined}>{kp.title}</span>
                      {kp.mastered ? (
                        <span className={`${styles.badge} ${styles.badgeSuccess}`}>已掌握</span>
                      ) : kp.learned ? (
                        <span className={`${styles.badge} ${styles.badgeSuccess}`}>已学</span>
                      ) : null}
                      {kp.pinned ? (
                        <span className={`${styles.badge} ${styles.badgeAccent}`}>已钉选</span>
                      ) : null}
                      {kp.attempts > 0 ? (
                        <span className={styles.badge}>
                          已练 {kp.attempts} 次 · 错 {kp.wrong}
                        </span>
                      ) : (
                        <span className={styles.badge}>未练</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
