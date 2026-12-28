import { useMemo } from 'react';
import type { QueueItemDTO } from '@accounting/contracts';
import { buildTaskDesk } from '../transforms';
import { EmptyState, ErrorNotice, ErrorState, LoadingBlock, ProgressBar, SectionHeader, StatCard } from '../ui';
import { formatDuration, formatPercent } from '../format';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

const ORIGIN_LABEL: Record<QueueItemDTO['origin'], string> = {
  review: '复习',
  new: '新题',
  pin: '图钉',
  search: '搜索',
  mistake: '错题',
};

const STATUS_LABEL: Record<QueueItemDTO['status'], string> = {
  pending: '待答',
  done: '已答',
  skipped: '跳过',
  evicted: '淘汰',
};

const STATE_LABEL: Record<number, string> = {
  0: '新卡',
  1: '学习中',
  2: '复习中',
  3: '重学',
};

/**
 * 任务台：/api/queue/today（今日待答/队列构成/items）+ /api/stats/today（已答、正确、上限、连续天数、时长）。
 */
export function TasksTab({ content, data }: TabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const queue = data.todayQueue;
  const stats = data.statsToday;
  const model = useMemo(() => buildTaskDesk(queue.data, stats.data), [queue.data, stats.data]);

  if (queue.status === 'loading' && stats.status === 'loading' && !model) {
    return <LoadingBlock label="正在加载今日任务…" />;
  }
  if (queue.status === 'error' && stats.status === 'error' && !model) {
    return (
      <ErrorState
        message={`今日任务加载失败：${queue.error ?? '未知错误'}；${stats.error ?? '未知错误'}`}
        onRetry={data.reload}
      />
    );
  }

  return (
    <div className={styles.section}>
      <SectionHeader
        title="任务台"
        description="今天的答题任务：待答队列来自 FSRS 复习 + 新题 + 图钉 + 错题 + 搜索加练。"
      />

      {queue.status === 'error' ? (
        <ErrorNotice message={`今日队列加载失败：${queue.error ?? '未知错误'}`} />
      ) : null}
      {stats.status === 'error' ? (
        <ErrorNotice message={`今日统计加载失败：${stats.error ?? '未知错误'}`} />
      ) : null}

      {!model || !model.hasData ? (
        <EmptyState
          title="今日暂无任务数据"
          description="今天还没有待答题目或学习记录。到题库答题后，这里会显示待答队列、已答进度与学习时长。"
          testId="tasks-empty"
        />
      ) : (
        <>
          <p className={styles.sectionDesc}>
            日期 {model.dayKey || '—'} · 队列 {model.queueTotal} 项（已答 {model.queueDone} · 待答{' '}
            {model.queuePending} · 跳过 {model.queueSkipped}）
          </p>

          <div className={styles.statGrid}>
            <StatCard
              label="今日已答"
              value={`${model.answered}/${model.cap}`}
              hint={`答对 ${model.correct} 题${model.accuracy !== null ? ` · 正确率 ${formatPercent(model.accuracy)}` : ''}`}
            />
            <StatCard
              label="今日待答"
              value={String(model.pendingCount)}
              hint={`队列中 pending ${model.queuePending} 项`}
            />
            <StatCard
              label="今日完成率"
              value={formatPercent(model.completionRate)}
              hint="已答 ÷ 每日上限 cap"
            />
            <StatCard
              label="连续学习"
              value={`${model.streakDays} 天`}
              hint={`学习时长 ${formatDuration(model.activeMs)} · 答题 ${formatDuration(model.questionMs)}`}
            />
          </div>

          <div className={styles.card}>
            <div className={styles.progress}>
              <ProgressBar
                value={model.completionRate}
                label="今日任务完成率"
                valueLabel={`今日任务完成率 ${formatPercent(model.completionRate)}（已答 ${model.answered} / 上限 ${model.cap}）`}
              />
            </div>
          </div>

          {queue.data && queue.data.items.length > 0 ? (
            <>
              <h3 className={styles.sectionTitle}>今日队列（前 10 项）</h3>
              <ol className={styles.queueList} data-testid="tasks-queue">
                {queue.data.items.slice(0, 10).map((item) => {
                  const question = snapshot?.questions[item.questionId];
                  const stem = question?.stem ?? item.questionId;
                  return (
                    <li key={item.queueItemId} className={styles.queueItem}>
                      <span className={styles.queueItemTitle}>{stem}</span>
                      <span className={styles.badge}>{ORIGIN_LABEL[item.origin] ?? item.origin}</span>
                      <span
                        className={`${styles.badge} ${
                          item.status === 'done'
                            ? styles.badgeSuccess
                            : item.status === 'pending'
                              ? styles.badgeAccent
                              : undefined
                        }`}
                      >
                        {STATUS_LABEL[item.status] ?? item.status}
                      </span>
                      {item.state ? (
                        <span className={styles.badge}>
                          {STATE_LABEL[item.state.state] ?? `state ${item.state.state}`} · 稳定度{' '}
                          {item.state.stability.toFixed(1)} 天
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
