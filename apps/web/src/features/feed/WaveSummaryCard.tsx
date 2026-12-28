/**
 * 波次结算卡（05 §4.3）：累计 15 次 submit 后插入。
 * 展示本波正确率 / 平均用时 / 累计今日进度 / 「继续下一波」。
 */
import { formatSeconds } from './answers';
import type { WaveSummaryData } from './types';
import styles from './WaveSummaryCard.module.css';

export interface WaveSummaryCardProps {
  summary: WaveSummaryData;
  onContinue: () => void;
}

export function WaveSummaryCard({ summary, onContinue }: WaveSummaryCardProps) {
  const { waveIndex, total, correct, avgElapsedMs, answeredToday, cap } = summary;
  const accuracy =
    total > 0 ? `${Math.round((correct / total) * 100)}%（${correct}/${total}）` : '—';
  const avgTime = total > 0 ? `${formatSeconds(avgElapsedMs)} 秒` : '—';

  return (
    <section
      className={styles.card}
      data-testid="wave-card"
      aria-label={`第 ${waveIndex} 波结算`}
    >
      <p className={styles.kicker}>波次结算</p>
      <h2 className={styles.title}>
        第 {waveIndex} 波完成 <span aria-hidden="true">🎉</span>
      </h2>

      <dl className={styles.grid}>
        <div className={styles.cell}>
          <dt className={styles.label}>本波正确率</dt>
          <dd className={styles.value} data-testid="wave-accuracy">
            {accuracy}
          </dd>
        </div>
        <div className={styles.cell}>
          <dt className={styles.label}>平均用时</dt>
          <dd className={styles.value} data-testid="wave-avg-time">
            {avgTime}
          </dd>
        </div>
        <div className={styles.cell}>
          <dt className={styles.label}>累计今日进度</dt>
          <dd className={styles.value} data-testid="wave-progress">
            {answeredToday} / {cap}
          </dd>
        </div>
      </dl>

      <button
        type="button"
        className={styles.continueButton}
        data-testid="wave-continue"
        onClick={onContinue}
      >
        继续下一波
      </button>
    </section>
  );
}

export default WaveSummaryCard;
