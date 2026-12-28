import { useMemo } from 'react';
import { buildCodex } from '../transforms';
import { EmptyState, ErrorNotice, LoadingBlock, ProgressBar, SectionHeader, StatCard } from '../ui';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

/**
 * 图鉴：徽章墙（已学 KP / 已掌握 KP / 图钉 / 连续学习 / 周答题）+ 已学 KP 徽章。
 * 数据字段：/api/queue/today items[].state {state, stability, reps} × 内容 QuestionDTO.kpIds → KP；
 * /api/pins {targetType:'kp'}；/api/stats/today {streakDays}；/api/stats/week {totals.answered}。
 * 无任何记录 → EmptyState（不造假）。
 */
export function CodexTab({ content, data }: TabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const model = useMemo(
    () =>
      buildCodex(
        snapshot,
        data.todayQueue.data,
        data.pins.data,
        data.statsToday.data,
        data.statsWeek.data,
      ),
    [snapshot, data.todayQueue.data, data.pins.data, data.statsToday.data, data.statsWeek.data],
  );

  if (content.status === 'loading') {
    return <LoadingBlock label="正在加载图鉴…" />;
  }

  const errors: string[] = [];
  if (data.todayQueue.status === 'error') errors.push(`今日队列：${data.todayQueue.error ?? '未知错误'}`);
  if (data.pins.status === 'error') errors.push(`图钉：${data.pins.error ?? '未知错误'}`);
  if (data.statsToday.status === 'error') errors.push(`今日统计：${data.statsToday.error ?? '未知错误'}`);
  if (data.statsWeek.status === 'error') errors.push(`周统计：${data.statsWeek.error ?? '未知错误'}`);

  const learned = model.items.filter((item) => item.learned);
  const mastered = model.items.filter((item) => item.mastered);
  const unlockedCount = model.badges.filter((badge) => badge.unlocked).length;

  return (
    <div className={styles.section}>
      <SectionHeader
        title="图鉴"
        description="把学过的知识点与坚持的痕迹收进图鉴：徽章全部由真实学习数据推导。"
        aside={<span className={styles.tag}>{unlockedCount} 枚已解锁</span>}
      />

      {errors.length > 0 ? <ErrorNotice message={`部分数据加载失败：${errors.join('；')}`} /> : null}

      {!model.hasAny ? (
        <EmptyState
          title="图鉴尚未点亮"
          description="还没有已学知识点、图钉、连续学习或本周答题记录。开始做题、钉选知识点后，这里会解锁徽章与 KP 图鉴。"
          testId="codex-empty"
        />
      ) : (
        <>
          <div className={styles.statGrid}>
            <StatCard label="已学 KP" value={String(model.learnedCount)} hint="来自队列 items[].state（reps>0）" />
            <StatCard
              label="已掌握 KP"
              value={String(model.masteredCount)}
              hint="state=2 且 stability≥7 天"
            />
            <StatCard label="已钉选 KP" value={String(model.kpPinCount)} hint="来自 /api/pins" />
            <StatCard
              label="连续学习"
              value={`${data.statsToday.data?.streakDays ?? 0} 天`}
              hint="来自 /api/stats/today"
            />
          </div>

          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>徽章墙</h3>
            <ul className={styles.badgeWall} data-testid="codex-badges">
              {model.badges.map((badge) => (
                <li
                  key={badge.id}
                  className={`${styles.badgeCard} ${badge.unlocked ? styles.badgeCardUnlocked : ''}`}
                  data-testid={`badge-${badge.id}`}
                >
                  <div className={styles.badgeTitle}>
                    <span>{badge.title}</span>
                    <span className={`${styles.badge} ${badge.unlocked ? styles.badgeSuccess : undefined}`}>
                      {badge.unlocked ? '已解锁' : '未解锁'}
                    </span>
                  </div>
                  <p className={styles.badgeDesc}>{badge.description}</p>
                  <div className={styles.progress}>
                    <ProgressBar
                      value={badge.target > 0 ? Math.min(1, badge.progress / badge.target) : 0}
                      label={`${badge.title}进度`}
                      valueLabel={`${badge.title}进度 ${Math.min(badge.progress, badge.target)}/${badge.target}（当前 ${badge.progress}）`}
                    />
                  </div>
                  <p className={styles.badgeDesc}>
                    当前 {badge.progress} · 需要 {badge.target} {badge.unit}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>已掌握 KP（{mastered.length}）</h3>
            {mastered.length === 0 ? (
              <p className={styles.sectionDesc}>还没有已掌握的知识点（state=2 且 stability≥7 天）。</p>
            ) : (
              <ul className={styles.kpChips} data-testid="codex-mastered">
                {mastered.map((item) => (
                  <li key={item.kpId} className={`${styles.kpChip} ${styles.kpChipMastered}`}>
                    {item.title} · 稳定度 {item.stability.toFixed(1)} 天
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>已学 KP（{learned.length}）</h3>
            {learned.length === 0 ? (
              <p className={styles.sectionDesc}>还没有已学的知识点。</p>
            ) : (
              <ul className={styles.kpChips} data-testid="codex-learned">
                {learned.map((item) => (
                  <li key={item.kpId} className={styles.kpChip}>
                    {item.title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className={styles.fields}>
            数据字段：/api/queue/today items[].state {'{'}state, stability, reps{'}'} × 内容 QuestionDTO.kpIds → KP；
            /api/pins {'{'}targetType:'kp', targetId{'}'}；/api/stats/today {'{'}streakDays{'}'}；/api/stats/week
            {' '}
            {'{'}totals.answered{'}'}。已学 = reps&gt;0 或 state&gt;0；已掌握 = state=2 且 stability≥7 天。
          </p>
        </>
      )}
    </div>
  );
}
