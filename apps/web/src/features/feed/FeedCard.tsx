/**
 * FeedCard：今日推流单卡（05 §4.2）。
 * 顶部小条（学科 tag / KP 名 / 题号 / 图钉） → 题干 → 选项区 → 作答后结果区（对错徽标 / 正确答案 / 解析 / 来源 / 置信度 / 下一题）→ 跳过。
 * 点选即提交（多选需「确认」）；键盘 1–4 快选，多选 Enter 确认。
 */
import { useCallback, useEffect, useState } from 'react';
import type { CardStateDTO, Pin, QuestionDTO, QueueItemDTO } from '@accounting/contracts';
import {
  canonicalKeys,
  collectSources,
  confidenceLevelLabel,
  formatConfidenceScore,
  formatCorrectAnswer,
  formatSeconds,
  isAnswerCorrect,
  subjectLabel,
} from './answers';
import type { AnswerOutcome } from './types';
import styles from './FeedCard.module.css';

export interface FeedCardProps {
  /** 队列项（05 §4.1 props 契约） */
  item: QueueItemDTO;
  question: QuestionDTO;
  state: CardStateDTO | null;
  /** 进入本题到本次渲染的时钟差（ms）；提交时由 FeedPage 计算最终值 */
  elapsedMs: number;
  /** 当前题目的图钉（无则 null） */
  pin: Pin | null;
  /** 扩展：KP 名称（来自内容仓库） */
  kpTitle?: string | null;
  /** 扩展：KP 来源（用于来源区展示） */
  kpSources?: readonly { sourceId: string; locator: string }[] | null;
  /** 扩展：当前作答结果（未答为 null / undefined） */
  outcome?: AnswerOutcome | null;
  /** 扩展：提交进行中（禁用选项） */
  submitting?: boolean;
  /** 扩展：题序（第 position 题 / 共 total 题） */
  position?: number;
  total?: number;
  /** 点选提交（单选/判断立即调用；多选在「确认」后调用）。selected 为按选项顺序的 key 列表 */
  onAnswer: (selected: string[], correct: boolean) => void;
  /** 结果区「下一题」 */
  onNext: () => void;
  /** 跳过（不记 answered、不写 review_log） */
  onSkip: () => void;
  /** 图钉 toggle：传目标状态 */
  onPin: (nextPinned: boolean) => void;
}

const JUDGE_KEYS = new Set(['T', 'F', 'TRUE', 'FALSE']);

function isJudgeQuestion(question: QuestionDTO): boolean {
  return question.type === 'judge';
}

async function readIgnored(_item: QueueItemDTO, _state: CardStateDTO | null): Promise<void> {
  // 保留 item/state 供未来 FSRS 展示（下次到期时间等），当前不渲染。
  void _item;
  void _state;
}
void readIgnored;
void JUDGE_KEYS;

export function FeedCard(props: FeedCardProps) {
  const {
    question,
    pin,
    kpTitle,
    kpSources,
    outcome,
    submitting = false,
    position,
    total,
    onAnswer,
    onNext,
    onSkip,
    onPin,
    elapsedMs,
  } = props;

  const answered = !!outcome;
  const [draft, setDraft] = useState<string[]>([]);

  // 题目切换时清空多选草稿（FeedPage 也会用 key 重新挂载；此处兜底）
  useEffect(() => {
    setDraft([]);
  }, [question.id]);

  const lockOptions = answered || submitting;
  const pinned = !!pin;

  const submitSelection = useCallback(
    (selected: readonly string[]) => {
      if (lockOptions) return;
      const set = new Set(selected);
      const ordered = question.options.map((o) => o.key).filter((k) => set.has(k));
      if (ordered.length === 0) return;
      onAnswer(ordered, isAnswerCorrect(question, ordered));
    },
    [lockOptions, question, onAnswer],
  );

  const handlePick = useCallback(
    (key: string) => {
      if (lockOptions) return;
      if (question.type === 'multiple') {
        setDraft((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
      } else {
        submitSelection([key]);
      }
    },
    [lockOptions, question.type, submitSelection],
  );

  // 键盘 1–4 快选 / 多选 Enter 确认（05 §4.3 无障碍）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (lockOptions) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (event.key === 'Enter' && question.type === 'multiple') {
        if (draft.length > 0) {
          event.preventDefault();
          submitSelection(draft);
        }
        return;
      }
      if (!/^[1-4]$/.test(event.key)) return;
      const option = question.options[Number(event.key) - 1];
      if (!option) return;
      event.preventDefault();
      if (question.type === 'multiple') {
        handlePick(option.key);
      } else {
        submitSelection([option.key]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockOptions, question, draft, submitSelection, handlePick]);

  const answerKeys = canonicalKeys(question, question.answer);
  const selectedCanonical = outcome ? canonicalKeys(question, outcome.selected) : [];
  const draftCanonical = canonicalKeys(question, draft);
  const judge = isJudgeQuestion(question);
  const sources = collectSources(question, kpSources);
  const confidence = question.confidence;

  const optionState = (key: string): 'correct' | 'wrong' | 'idle' | undefined => {
    if (!outcome) return undefined;
    if (answerKeys.includes(key)) return 'correct';
    if (selectedCanonical.includes(key)) return 'wrong';
    return 'idle';
  };

  const isSelected = (key: string): boolean => {
    if (outcome) return selectedCanonical.includes(key);
    return draftCanonical.includes(key);
  };

  return (
    <article
      className={styles.card}
      data-testid="feed-card"
      data-question-id={question.id}
      data-elapsed-ms={elapsedMs}
      aria-busy={submitting || undefined}
    >
      <header className={styles.topStrip}>
        <span className={styles.subjectTag} data-testid="feed-subject">
          {subjectLabel(question.subject)}
        </span>
        {kpTitle ? (
          <span className={styles.kpName} data-testid="feed-kp">
            {kpTitle}
          </span>
        ) : null}
        {typeof position === 'number' && typeof total === 'number' ? (
          <span className={styles.position} data-testid="feed-position">
            第 {position} / {total} 题
          </span>
        ) : null}
        <button
          type="button"
          className={styles.pinButton}
          aria-pressed={pinned}
          aria-label={pinned ? '取消图钉' : '图钉此题'}
          data-testid="feed-pin"
          onClick={() => onPin(!pinned)}
        >
          <span aria-hidden="true">{pinned ? '📌' : '📍'}</span> {pinned ? '已钉' : '图钉'}
        </button>
      </header>

      <h2 className={styles.stem} data-testid="feed-stem">
        {question.stem}
      </h2>

      <div className={styles.options} role="group" aria-label="选项">
        {question.options.map((opt) => {
          const state = optionState(opt.key);
          return (
            <button
              key={opt.key}
              type="button"
              className={styles.option}
              aria-pressed={isSelected(opt.key)}
              disabled={lockOptions}
              data-testid={`feed-option-${opt.key}`}
              data-state={state}
              onClick={() => handlePick(opt.key)}
            >
              {judge ? (
                <span className={styles.optText}>{opt.text}</span>
              ) : (
                <>
                  <span className={styles.optKey}>{opt.key}</span>
                  <span className={styles.optText}>{opt.text}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {question.type === 'multiple' && !answered ? (
        <button
          type="button"
          className={styles.confirm}
          disabled={draft.length === 0 || submitting}
          data-testid="feed-confirm"
          onClick={() => submitSelection(draft)}
        >
          确认
        </button>
      ) : null}

      {!answered ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.skip}
            data-testid="feed-skip"
            onClick={onSkip}
          >
            跳过
          </button>
        </div>
      ) : null}

      {outcome ? (
        <section className={styles.result} aria-live="polite" data-testid="feed-result">
          <div className={styles.resultHead}>
            <span
              className={outcome.correct ? styles.badgeOk : styles.badgeBad}
              data-testid="feed-verdict"
            >
              {outcome.correct ? '回答正确' : '回答错误'}
            </span>
            {outcome.status === 'queued' ? (
              <span className={styles.queued} data-testid="feed-queued">
                已暂存，待联网提交
              </span>
            ) : null}
            {outcome.status === 'confirmed' && outcome.replayed ? (
              <span className={styles.replayed} data-testid="feed-replayed">
                已补交确认
              </span>
            ) : null}
            <span className={styles.elapsed} data-testid="feed-elapsed">
              用时 {formatSeconds(outcome.elapsedMs)} 秒
            </span>
          </div>

          <p className={styles.answerLine} data-testid="feed-correct-answer">
            <span className={styles.label}>正确答案：</span>
            {formatCorrectAnswer(question)}
          </p>

          <div className={styles.explanationBox}>
            <span className={styles.label}>解析</span>
            <p className={styles.explanation} data-testid="feed-explanation">
              {question.explanation}
            </p>
          </div>

          <dl className={styles.meta}>
            <div className={styles.metaRow} data-testid="feed-sources">
              <dt className={styles.label}>来源</dt>
              <dd className={styles.metaValue}>
                {sources.map((s) => (
                  <span key={`${s.sourceId}@${s.locator}`} className={styles.source}>
                    {s.sourceId} · {s.locator}
                  </span>
                ))}
              </dd>
            </div>
            <div className={styles.metaRow} data-testid="feed-confidence">
              <dt className={styles.label}>置信度</dt>
              <dd className={styles.metaValue}>
                {formatConfidenceScore(confidence.score)} · {confidenceLevelLabel(confidence.level)}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            className={styles.next}
            data-testid="feed-next"
            onClick={onNext}
          >
            下一题
          </button>
        </section>
      ) : null}
    </article>
  );
}

export default FeedCard;
