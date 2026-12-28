import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { SectionHeader } from '../../components/SectionHeader';
import { useContent } from '../../lib/content';
import styles from './subject.module.css';

/** /subjects：学科总览（移动端底部 tab「学科」落点）。 */
export function SubjectListPage() {
  const content = useContent();
  const snapshot = content.snapshot;

  const subjects = useMemo(
    () => [...(snapshot?.subjects ?? [])].sort((a, b) => a.order - b.order),
    [snapshot],
  );

  if (!snapshot) {
    if (content.status === 'error') {
      return (
        <div className={styles.page} data-testid="subject-list-page">
          <ErrorState title="内容加载失败" message={content.error ?? undefined} onRetry={content.reload} />
        </div>
      );
    }
    return (
      <div className={styles.page} data-testid="subject-list-page">
        <Skeleton lines={2} height={24} />
        <Skeleton lines={4} height={72} />
      </div>
    );
  }

  return (
    <div className={styles.page} data-testid="subject-list-page">
      <SectionHeader as="h1" title="学科" subtitle="选择一个学科开始复习" />
      {subjects.length === 0 ? (
        <EmptyState title="暂无学科内容" description="内容编译完成后会出现在这里。" icon="book" />
      ) : (
        <ul className={styles.subjectGrid}>
          {subjects.map((s) => {
            const index = snapshot.indexes?.[s.id];
            const chapterCount = index?.chapters?.length ?? 0;
            const kpCount = Object.values(snapshot.kps ?? {}).filter((kp) => kp.subject === s.id).length;
            const questionCount = Object.values(snapshot.questions ?? {}).filter((q) => q.subject === s.id).length;
            const href = s.id === 'comprehensive' ? '/subjects/comprehensive' : `/subjects/${encodeURIComponent(s.id)}`;
            return (
              <li key={s.id}>
                <Link to={href} className={styles.subjectCard} data-testid={`subject-card-${s.id}`}>
                  <h2 className={styles.subjectName}>{s.title}</h2>
                  <span className={styles.subjectMeta}>
                    {chapterCount} 章节 · {kpCount} 知识点 · {questionCount} 题
                  </span>
                  <span className={styles.subjectHint}>
                    {s.role === 'system' ? '综合素质 · 7 个标签页' : '点击查看章节与知识点'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default SubjectListPage;
