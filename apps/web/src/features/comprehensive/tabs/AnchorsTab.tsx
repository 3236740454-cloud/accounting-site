import { useMemo } from 'react';
import { collectRealityAnchors, getComprehensiveKps } from '../transforms';
import { EmptyState, ErrorState, LoadingBlock, SectionHeader } from '../ui';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

/**
 * 现实锚点：综合素质 KP 的 blocks（kind='case'）与 KP tags。
 * 数据来源：useContent() → KnowledgePointDTO.blocks / tags（纯内容，无额外 API）。
 */
export function AnchorsTab({ content }: TabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const kps = useMemo(() => getComprehensiveKps(snapshot), [snapshot]);
  const anchors = useMemo(() => collectRealityAnchors(kps), [kps]);
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const kp of kps) {
      for (const tag of kp.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [kps]);

  if (content.status === 'loading') {
    return <LoadingBlock label="正在加载现实锚点…" />;
  }
  if (content.status === 'error') {
    return (
      <ErrorState
        message={`综合素质知识点加载失败：${content.error ?? '未知错误'}`}
        onRetry={content.refresh}
      />
    );
  }
  if (kps.length === 0) {
    return (
      <div className={styles.section}>
        <EmptyState
          title="暂无综合素质知识点"
          description="内容仓库还没有发布综合素质（comprehensive）知识点，现实锚点无从提取。"
          testId="anchors-empty"
        />
      </div>
    );
  }

  return (
    <div className={styles.section}>
      <SectionHeader
        title="现实锚点"
        description="把抽象知识点锚定到真实情境：来自综合素质 KP 的 kind='case' 内容块，附相关标签。"
        aside={<span className={styles.tag}>{anchors.length} 个案例</span>}
      />

      {anchors.length === 0 ? (
        <EmptyState
          title="暂无现实锚点案例"
          description="综合素质知识点中还没有 kind='case' 的内容块。内容仓库补充案例后会自动出现在这里。"
          testId="anchors-empty-state"
        />
      ) : (
        <ul className={styles.anchorList} data-testid="anchors-list">
          {anchors.map((anchor) => (
            <li
              key={`${anchor.kpId}-${anchor.title}`}
              className={styles.anchorCard}
              data-testid={`anchor-${anchor.kpId}`}
            >
              <div className={styles.anchorKp}>
                <span className={styles.tag}>{anchor.kpTitle}</span>
                {anchor.anchor ? (
                  <span className={`${styles.badge} ${styles.badgeAccent}`}>锚点：{anchor.anchor}</span>
                ) : null}
              </div>
              <h3 className={styles.anchorTitle}>{anchor.title}</h3>
              <p className={styles.anchorText}>{anchor.text}</p>
              {anchor.tags.length > 0 ? (
                <div className={styles.anchorFoot}>
                  {anchor.tags.map((tag) => (
                    <span key={tag} className={styles.tag}>
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className={styles.card}>
        <h3 className={styles.sectionTitle}>相关标签</h3>
        {tagCounts.length > 0 ? (
          <ul className={styles.badgeList} aria-label="综合素质知识点标签">
            {tagCounts.map(([tag, count]) => (
              <li key={tag}>
                <span className={styles.tag}>
                  {tag} ×{count}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.sectionDesc}>综合素质知识点尚未标注标签。</p>
        )}
      </div>
    </div>
  );
}
