import type { KnowledgePointDTO } from '@accounting/contracts';
import { EmptyState } from './ui';
import styles from './comprehensive.module.css';

export interface KpDetailCardProps {
  kp: KnowledgePointDTO | null;
  chapterTitle?: string;
  pinned?: boolean;
}

/** 点击 3D/2D 节点后的 KP 详情：标题 / 摘要 / 标签 / 来源（无则空态）。 */
export function KpDetailCard({ kp, chapterTitle, pinned = false }: KpDetailCardProps) {
  if (!kp) {
    return (
      <div className={styles.detail} data-testid="kp-detail-empty" aria-live="polite">
        <EmptyState
          title="未选择知识点"
          description="在 3D 知识球或 2D 列表中点击一个节点，查看 KP 标题、摘要与来源。"
          testId="kp-detail-empty-state"
        />
      </div>
    );
  }
  return (
    <section className={styles.detail} data-testid="kp-detail" aria-live="polite" aria-label={`知识点详情：${kp.title}`}>
      <h3 className={styles.detailTitle}>{kp.title}</h3>
      <div className={styles.detailMeta}>
        <span className={styles.tag}>{chapterTitle ?? kp.chapterId}</span>
        <span className={styles.tag}>权重 {Math.round(kp.examWeight * 100)}%</span>
        <span className={styles.tag}>置信度 {Math.round(kp.confidence.score * 100)}%</span>
        {pinned ? <span className={`${styles.badge} ${styles.badgeAccent}`}>已钉选</span> : null}
      </div>
      <p className={styles.detailSummary}>{kp.summary}</p>
      {kp.tags.length > 0 ? (
        <ul className={styles.badgeList} aria-label="标签">
          {kp.tags.map((tag) => (
            <li key={tag}>
              <span className={styles.tag}>{tag}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <h4 className={styles.detailSubhead}>来源</h4>
      {kp.sources.length > 0 ? (
        <ul className={styles.sourceList} data-testid="kp-sources">
          {kp.sources.map((source, index) => (
            <li key={`${source.sourceId}-${index}`}>
              {source.locator}（{source.sourceId}）
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.sectionDesc}>该知识点暂无来源信息。</p>
      )}
    </section>
  );
}
