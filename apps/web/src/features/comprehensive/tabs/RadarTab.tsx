import { useMemo } from 'react';
import { buildMemoryRadar } from '../transforms';
import { RadarChart } from '../RadarChart';
import { EmptyState, ErrorState, LoadingBlock, SectionHeader } from '../ui';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

/**
 * 记忆雷达：SVG 自绘。数据来自 /api/stats/questions（正确率/覆盖度/练习量）+ /api/stats/week（周汇总），
 * 内容已加载时按学科聚合，否则退回题目维度；所用字段写在图和页面说明里。
 */
export function RadarTab({ content, data }: TabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const statsQuestions = data.statsQuestions;
  const model = useMemo(
    () => buildMemoryRadar(snapshot, statsQuestions.data, data.statsWeek.data),
    [snapshot, statsQuestions.data, data.statsWeek.data],
  );

  if (statsQuestions.status === 'loading' && !model) {
    return <LoadingBlock label="正在加载答题统计…" />;
  }
  if (statsQuestions.status === 'error' && !model) {
    return (
      <ErrorState
        message={`答题统计加载失败：${statsQuestions.error ?? '未知错误'}`}
        onRetry={data.reload}
      />
    );
  }

  return (
    <div className={styles.section}>
      <SectionHeader
        title="记忆雷达"
        description="按学科看正确率、覆盖度与练习量；数据只来自你的答题记录。"
      />

      {statsQuestions.status === 'error' ? (
        <p className={styles.notice} role="alert">
          答题统计刷新失败：{statsQuestions.error ?? '未知错误'}
        </p>
      ) : null}

      {!model ? (
        <EmptyState
          title="暂无记忆数据"
          description="完成至少一次答题后，这里会按学科聚合正确率、覆盖度与练习量，画出记忆雷达。"
          testId="radar-empty"
        />
      ) : (
        <>
          <RadarChart model={model} />
          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>口径与字段</h3>
            <p className={styles.fields}>{model.fields}</p>
            <p className={styles.sectionDesc}>
              {model.kind === 'subjects'
                ? '当前按学科维度聚合（内容已加载，题目可映射到学科）。'
                : '当前按题目维度聚合（内容未加载或题目无法映射到学科时自动回退）。'}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
