import { useMemo } from 'react';
import { buildWeekReport } from '../transforms';
import { EmptyState, ErrorNotice, ErrorState, LoadingBlock, SectionHeader, StatCard } from '../ui';
import { formatDuration, formatPercent } from '../format';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

/**
 * 复盘周报：/api/stats/week（7 天趋势 + totals）+ /api/stats/questions（易错 KP 聚合）+ /api/mistakes（错题本）。
 * 无答题且无时长 → EmptyState。
 */
export function WeeklyTab({ content, data }: TabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const week = data.statsWeek;
  const statsQuestions = data.statsQuestions;
  const mistakes = data.mistakes;
  const report = useMemo(
    () => buildWeekReport(snapshot, week.data, statsQuestions.data, mistakes.data),
    [snapshot, week.data, statsQuestions.data, mistakes.data],
  );

  if (week.status === 'loading' && !report) {
    return <LoadingBlock label="正在加载周报复盘…" />;
  }
  if (week.status === 'error' && !report) {
    return (
      <ErrorState
        message={`周报数据加载失败：${week.error ?? '未知错误'}`}
        onRetry={data.reload}
      />
    );
  }

  return (
    <div className={styles.section}>
      <SectionHeader
        title="复盘周报"
        description="一周的答题量、正确率、学习时长、易错知识点与错题本；只基于真实学习记录。"
      />

      {week.status === 'error' ? (
        <ErrorNotice message={`周报数据刷新失败：${week.error ?? '未知错误'}`} />
      ) : null}
      {statsQuestions.status === 'error' ? (
        <ErrorNotice message={`答题统计加载失败：${statsQuestions.error ?? '未知错误'}（易错知识点暂缺）`} />
      ) : null}
      {mistakes.status === 'error' ? (
        <ErrorNotice message={`错题本加载失败：${mistakes.error ?? '未知错误'}`} />
      ) : null}

      {!report ? (
        <EmptyState
          title="本周暂无学习记录"
          description="本周还没有答题或学习时长数据。完成几天练习后再来看周报，这里会显示趋势、易错点与错题本。"
          testId="weekly-empty"
        />
      ) : (
        <>
          <p className={styles.sectionDesc}>
            统计区间 {report.fromDayKey} ～ {report.toDayKey}
          </p>

          <div className={styles.statGrid}>
            <StatCard
              label="本周答题"
              value={`${report.totals.answered} 题`}
              hint={`答对 ${report.totals.correct} 题`}
            />
            <StatCard
              label="本周正确率"
              value={report.totals.accuracy === null ? '—' : formatPercent(report.totals.accuracy)}
              hint="答对 ÷ 已答"
            />
            <StatCard
              label="学习时长"
              value={formatDuration(report.totals.activeMs)}
              hint={`其中答题 ${formatDuration(report.totals.questionMs)}`}
            />
            <StatCard
              label="活跃天数"
              value={`${report.days.filter((day) => day.answered > 0 || day.activeMs > 0).length}/${report.days.length}`}
              hint="有答题或学习时长的天数"
            />
          </div>

          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>每日正确率</h3>
            {report.hasTrend ? (
              <ul className={styles.bars} data-testid="weekly-bars">
                {report.days.map((day) => {
                  const percent = day.accuracy === null ? 0 : Math.max(0, Math.min(1, day.accuracy));
                  const label =
                    day.answered > 0
                      ? `${day.shortLabel}：答 ${day.answered} 题，正确率 ${formatPercent(percent)}，学习 ${formatDuration(day.activeMs)}`
                      : `${day.shortLabel}：无答题记录，学习 ${formatDuration(day.activeMs)}`;
                  return (
                    <li key={day.dayKey} className={styles.barCol} aria-label={label} data-testid={`bar-${day.dayKey}`}>
                      <span className={styles.barValue}>{day.answered > 0 ? formatPercent(percent) : '—'}</span>
                      <span className={styles.barTrack} aria-hidden="true">
                        <span
                          className={`${styles.barFill} ${day.answered === 0 ? styles.barFillZero : ''}`}
                          style={{ height: day.answered === 0 ? '0%' : `${Math.round(percent * 100)}%` }}
                        />
                      </span>
                      <span className={styles.barLabel} aria-hidden="true">
                        {day.shortLabel}
                      </span>
                      <span className={styles.srOnly}>{label}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.sectionDesc}>本周有学习时长，但没有答题记录，暂无正确率趋势。</p>
            )}
            <p className={styles.sectionDesc}>
              柱高 = 当日正确率（答对 ÷ 已答，0–100%）；「—」= 当日无答题。数据字段：/api/stats/week days[]
              {'{'}dayKey, answered, correct, activeMs, questionMs{'}'}。
            </p>
          </div>

          <div className={styles.card}>
            <h3 className={styles.sectionTitle}>易错知识点 Top 5</h3>
            {report.topErrorKps.length === 0 ? (
              <p className={styles.sectionDesc}>暂无错题记录（或答题统计尚未加载）。</p>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table} data-testid="weekly-error-table">
                  <caption className={styles.tableCaption}>按错误率降序；数据字段：/api/stats/questions attempts、wrong</caption>
                  <thead>
                    <tr>
                      <th scope="col">知识点</th>
                      <th scope="col" className={styles.num}>
                        练习
                      </th>
                      <th scope="col" className={styles.num}>
                        错
                      </th>
                      <th scope="col" className={styles.num}>
                        错误率
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topErrorKps.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">{row.label}</th>
                        <td className={styles.num}>{row.attempts}</td>
                        <td className={styles.num}>{row.wrong}</td>
                        <td className={styles.num}>{formatPercent(row.errorRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {report.topMistakes.length > 0 ? (
            <div className={styles.card}>
              <h3 className={styles.sectionTitle}>错题本 Top 5</h3>
              <div className={styles.tableScroll}>
                <table className={styles.table} data-testid="weekly-mistakes-table">
                  <caption className={styles.tableCaption}>按累计错误次数降序；数据字段：/api/mistakes wrongCount、lastWrongAt</caption>
                  <thead>
                    <tr>
                      <th scope="col">题目</th>
                      <th scope="col" className={styles.num}>
                        错次
                      </th>
                      <th scope="col">最近答错</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topMistakes.map((row) => (
                      <tr key={row.questionId}>
                        <th scope="row">{row.label}</th>
                        <td className={styles.num}>{row.wrongCount}</td>
                        <td>{row.lastWrongAt ? row.lastWrongAt.slice(0, 10) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
