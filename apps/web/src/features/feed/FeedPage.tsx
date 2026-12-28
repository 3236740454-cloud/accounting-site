/**
 * FeedPage：今日推流（05 §4，路由 `/`）。
 *
 * 导出与 props 约定（供 left-nav / TopBar 对接）：
 *   export function FeedPage(props?: FeedPageProps): JSX.Element
 *   export default FeedPage
 *
 *   interface FeedPageProps {
 *     client?: ApiClient;                  // 注入 API 客户端（默认：?mock=1 → mockApi，否则真实 api）
 *     content?: ContentState;              // 注入内容状态（默认：mock 模式 → MOCK_CONTENT_STATE；否则使用 useContent()）
 *     answeredToday?: number;              // 初始「今日已答」数（默认取 /api/queue/today 的 answeredToday）
 *     onAnswered?: (answeredToday: number, info?: FeedAnsweredInfo) => void;
 *                                          // 已答数变化回调（装载完成、提交成功、outbox 重放成功时触发）→ TopBar 圆环
 *   }
 *
 * 数据流：GET /api/queue/today → items（pending）；
 *   内容仓库按 questionId 取 QuestionDTO（缺失则 console.warn 并跳过）；
 *   GET /api/pins 取图钉；POST /api/queue/serve 曝光；POST /api/review 提交（失败入 outbox）；
 *   POST /api/queue/skip 跳过（不记 answered、不写 review_log）。
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ReactNode, TouchEvent as ReactTouchEvent } from 'react';
import type {
  Pin,
  QuestionDTO,
  QueueItemDTO,
  ReviewRequest,
  TodayDTO,
} from '@accounting/contracts';
import { ApiClientError, api } from '../../lib/api';
import type { ApiClient } from '../../lib/api';
import { isoNow, nowMs } from '../../lib/clock';
import { useContent } from '../../lib/content';
import type { ContentState } from '../../lib/content';
import { enqueueReview, startAutoFlush, subscribe as subscribeOutbox } from '../../lib/outbox';
import { FeedCard } from './FeedCard';
import { WaveSummaryCard } from './WaveSummaryCard';
import { newIdempotencyKey } from './ids';
import { isMockEnabled, MOCK_CONTENT_STATE, mockApi } from './mock';
import { ratingFromAnswer } from './rating';
import type { AnswerOutcome, FeedAnsweredInfo, WaveSummaryData } from './types';
import styles from './FeedPage.module.css';

/** 竖向 swipe 阈值（px）与提交后防误触窗口（ms）（05 §4.3）。 */
export const SWIPE_THRESHOLD_PX = 60;
export const SWIPE_LOCK_MS = 300;
/** 波次大小（05 §4.3）。 */
export const WAVE_SIZE = 15;

const MAX_REQUEST_ELAPSED_MS = 600_000;

export interface FeedPageProps {
  client?: ApiClient;
  content?: ContentState;
  answeredToday?: number;
  onAnswered?: (answeredToday: number, info?: FeedAnsweredInfo) => void;
}

/* ------------------------------------------------------------------ */
/* Reducer                                                             */
/* ------------------------------------------------------------------ */

interface WaveTally {
  correct: number;
  total: number;
  totalMs: number;
}

interface FeedState {
  ready: boolean;
  dayKey: string;
  cap: number;
  answered: number;
  /** 今日队列（只含 pending 起步；已答项保留用于只读回看，跳过项移除） */
  items: QueueItemDTO[];
  /** 当前游标；index >= items.length 表示今日清完（空态） */
  index: number;
  /** queueItemId → 作答结果 */
  outcomes: Record<string, AnswerOutcome>;
  tally: WaveTally;
  /** 已达成 15 的倍数、尚未展示的结算卡 */
  wavePending: WaveSummaryData | null;
  /** 正在展示的结算卡 */
  wave: WaveSummaryData | null;
}

type FeedAction =
  | { type: 'init'; today: TodayDTO; answeredOverride?: number }
  | { type: 'submitLocal'; queueItemId: string; outcome: AnswerOutcome }
  | {
      type: 'submitConfirmed';
      queueItemId: string | null;
      idempotencyKey: string;
      answered: number;
      cap: number;
      replayed: boolean;
    }
  | { type: 'submitQueued'; queueItemId: string }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'continueWave' }
  | { type: 'skip'; queueItemId: string };

const INITIAL_STATE: FeedState = {
  ready: false,
  dayKey: '',
  cap: 150,
  answered: 0,
  items: [],
  index: 0,
  outcomes: {},
  tally: { correct: 0, total: 0, totalMs: 0 },
  wavePending: null,
  wave: null,
};

function removeItemAt(items: QueueItemDTO[], queueItemId: string): { items: QueueItemDTO[]; removedIdx: number } {
  const removedIdx = items.findIndex((i) => i.queueItemId === queueItemId);
  if (removedIdx === -1) return { items, removedIdx };
  return { items: items.filter((_, idx) => idx !== removedIdx), removedIdx };
}

function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case 'init': {
      const { today } = action;
      const answered =
        typeof action.answeredOverride === 'number'
          ? Math.max(action.answeredOverride, today.answeredToday)
          : today.answeredToday;
      return {
        ...INITIAL_STATE,
        ready: true,
        dayKey: today.dayKey,
        cap: today.cap,
        answered,
        items: today.items.filter((i) => i.status === 'pending'),
      };
    }
    case 'submitLocal': {
      const prev = state.outcomes[action.queueItemId];
      if (prev) return state;
      return {
        ...state,
        outcomes: { ...state.outcomes, [action.queueItemId]: action.outcome },
        tally: {
          correct: state.tally.correct + (action.outcome.correct ? 1 : 0),
          total: state.tally.total + 1,
          totalMs: state.tally.totalMs + action.outcome.elapsedMs,
        },
      };
    }
    case 'submitConfirmed': {
      let qid = action.queueItemId;
      if (!qid || !state.outcomes[qid]) {
        const found = Object.keys(state.outcomes).find(
          (k) => state.outcomes[k]?.idempotencyKey === action.idempotencyKey,
        );
        if (found) qid = found;
      }
      const prevOutcome = qid ? state.outcomes[qid] : undefined;
      const outcomes =
        qid && prevOutcome
          ? {
              ...state.outcomes,
              [qid]: { ...prevOutcome, status: 'confirmed' as const, replayed: action.replayed },
            }
          : state.outcomes;

      const prevAnswered = state.answered;
      const answered = Math.max(prevAnswered, action.answered);
      const cap = action.cap > 0 ? action.cap : state.cap;

      let wavePending = state.wavePending;
      let tally = state.tally;
      if (answered > prevAnswered && answered % WAVE_SIZE === 0) {
        const total = tally.total;
        wavePending = {
          waveIndex: Math.floor(answered / WAVE_SIZE),
          total,
          correct: tally.correct,
          avgElapsedMs: total > 0 ? tally.totalMs / total : 0,
          answeredToday: answered,
          cap,
        };
        tally = { correct: 0, total: 0, totalMs: 0 };
      }
      return { ...state, outcomes, answered, cap, wavePending, tally };
    }
    case 'submitQueued': {
      const prev = state.outcomes[action.queueItemId];
      if (!prev) return state;
      return {
        ...state,
        outcomes: {
          ...state.outcomes,
          [action.queueItemId]: { ...prev, status: 'queued' as const },
        },
      };
    }
    case 'next': {
      if (!state.wave && state.wavePending) {
        return { ...state, wave: state.wavePending, wavePending: null };
      }
      if (state.index < state.items.length) {
        return { ...state, index: state.index + 1 };
      }
      return state;
    }
    case 'prev': {
      if (state.wave) return { ...state, wave: null };
      if (state.index > 0) return { ...state, index: state.index - 1 };
      return state;
    }
    case 'continueWave': {
      if (!state.wave) return state;
      return { ...state, wave: null, index: Math.min(state.items.length, state.index + 1) };
    }
    case 'skip': {
      const { items, removedIdx } = removeItemAt(state.items, action.queueItemId);
      if (removedIdx === -1) return state;
      const index = removedIdx < state.index ? state.index - 1 : state.index;
      return { ...state, items, index: Math.max(0, Math.min(index, items.length)) };
    }
    default:
      return state;
  }
}

/* ------------------------------------------------------------------ */
/* 内容加载器兜底                                                       */
/* ------------------------------------------------------------------ */

function useContentSafe(): ContentState {
  try {
    return useContent();
  } catch (err) {
    return {
      status: 'error',
      snapshot: null,
      error: err instanceof Error ? err.message : '内容加载器不可用',
      isStale: false,
      refresh: () => {},
    };
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return '未知错误';
}

function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiClientError && err.status === 401;
}

/** 仅在内容仓库还没给出快照且加载失败时，展示内容错误态。 */
function contentBlocking(content: ContentState): boolean {
  return !content.snapshot && content.status !== 'ready';
}

/* ------------------------------------------------------------------ */
/* FeedPage                                                            */
/* ------------------------------------------------------------------ */

export function FeedPage(props: FeedPageProps = {}) {
  const mock = props.client ? false : isMockEnabled();
  const client: ApiClient = props.client ?? (mock ? mockApi : api);

  // hooks 必须无条件调用：内容加载器失败（含尚未实现的占位）时降级为 error 状态
  const hookedContent = useContentSafe();
  const content = props.content ?? (mock ? MOCK_CONTENT_STATE : hookedContent);
  const snapshot = content.snapshot;

  const [state, dispatch] = useReducer(feedReducer, INITIAL_STATE);
  const [submitting, setSubmitting] = useState(false);

  // 今日队列装载
  const [todayData, setTodayData] = useState<TodayDTO | null>(null);
  const [todayError, setTodayError] = useState<{ message: string; unauthorized: boolean } | null>(null);
  const [todayLoading, setTodayLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  // 图钉
  const [pins, setPins] = useState<Pin[]>([]);

  // 最新值 refs（事件回调 / 异步闭包里读取）
  const stateRef = useRef(state);
  stateRef.current = state;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const pinsRef = useRef<Pin[]>(pins);
  pinsRef.current = pins;

  const submittedRef = useRef(false);
  const enteredAtRef = useRef(nowMs());
  const lastSubmitAtRef = useRef(0);
  const warnedRef = useRef<Set<string>>(new Set());
  const skippedRef = useRef<Set<string>>(new Set());
  const pinsTouchedRef = useRef(false);
  const onAnsweredRef = useRef(props.onAnswered);
  onAnsweredRef.current = props.onAnswered;

  /* ---------------- 数据装载 ---------------- */

  useEffect(() => {
    let alive = true;
    setTodayLoading(true);
    setTodayError(null);
    client
      .getTodayQueue()
      .then((data) => {
        if (!alive) return;
        setTodayData(data);
        setTodayLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setTodayError({ message: errorMessage(err), unauthorized: isUnauthorized(err) });
        setTodayLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [client, reloadTick]);

  useEffect(() => {
    let alive = true;
    client
      .getPins()
      .then((res) => {
        if (alive && !pinsTouchedRef.current) setPins(res);
      })
      .catch(() => {
        /* 图钉加载失败不影响推流 */
      });
    return () => {
      alive = false;
    };
  }, [client]);

  // 队列初始化（当日或 dayKey 变化时）
  useEffect(() => {
    if (!todayData) return;
    if (!state.ready || state.dayKey !== todayData.dayKey) {
      dispatch({ type: 'init', today: todayData, answeredOverride: props.answeredToday });
    }
  }, [todayData, state.ready, state.dayKey, props.answeredToday]);

  /* ---------------- 当前题派生 ---------------- */

  const currentItem: QueueItemDTO | undefined = state.ready ? state.items[state.index] : undefined;
  const currentQuestion: QuestionDTO | undefined = currentItem
    ? snapshot?.questions[currentItem.questionId]
    : undefined;
  const currentOutcome: AnswerOutcome | null = currentItem
    ? (state.outcomes[currentItem.queueItemId] ?? null)
    : null;
  const currentKp = currentQuestion ? snapshot?.kps[currentQuestion.kpIds[0] ?? ''] : undefined;
  const currentPin: Pin | null = currentQuestion
    ? (pins.find((p) => p.targetType === 'question' && p.targetId === currentQuestion.id) ?? null)
    : null;
  const currentQueueItemId = currentItem?.queueItemId ?? null;

  /* ---------------- 曝光：切到某题时 POST /api/queue/serve（失败忽略） ---------------- */

  useEffect(() => {
    if (!currentQueueItemId) return;
    void client
      .serveQueueItem({ queueItemId: currentQueueItemId, servedAt: isoNow() })
      .catch(() => {
        /* 曝光失败忽略 */
      });
  }, [client, currentQueueItemId]);

  // 进入当前题的时钟起点（elapsedMs 基线）
  useEffect(() => {
    enteredAtRef.current = nowMs();
  }, [currentQueueItemId]);

  // 题目不在内容仓库：写日志并跳过该条，不阻塞
  useEffect(() => {
    if (!state.ready || !snapshot || state.wave) return;
    const item = state.items[state.index];
    if (!item) return;
    if (state.outcomes[item.queueItemId]) return;
    if (snapshot.questions[item.questionId]) return;
    if (!warnedRef.current.has(item.queueItemId)) {
      warnedRef.current.add(item.queueItemId);
      console.warn(`[feed] 题目不在内容仓库，跳过该条：${item.questionId}`);
    }
    dispatch({ type: 'skip', queueItemId: item.queueItemId });
  }, [state, snapshot]);

  /* ---------------- outbox：自动重放 + 重放成功回填 ---------------- */

  useEffect(() => {
    const stop = startAutoFlush({ submit: (req) => client.submitReview(req) });
    return stop;
  }, [client]);

  useEffect(() => {
    return subscribeOutbox((event) => {
      if (event.type !== 'dequeued') return;
      let queueItemId = event.entry.queueItemId;
      if (!queueItemId) {
        const s = stateRef.current;
        const hit = Object.keys(s.outcomes).find(
          (k) => s.outcomes[k]?.idempotencyKey === event.entry.idempotencyKey,
        );
        queueItemId = hit ?? null;
      }
      dispatch({
        type: 'submitConfirmed',
        queueItemId,
        idempotencyKey: event.entry.idempotencyKey,
        answered: event.response.today.answered,
        cap: event.response.today.cap,
        replayed: true,
      });
    });
  }, []);

  /* ---------------- 已答数回调（TopBar 圆环） ---------------- */

  const lastNotifiedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!state.ready) return;
    if (lastNotifiedRef.current === state.answered) return;
    lastNotifiedRef.current = state.answered;
    onAnsweredRef.current?.(state.answered);
  }, [state.ready, state.answered]);

  /* ---------------- 操作 ---------------- */

  const handleSkip = useCallback(
    (queueItemId: string) => {
      if (skippedRef.current.has(queueItemId)) return;
      const s = stateRef.current;
      const item = s.items.find((i) => i.queueItemId === queueItemId);
      if (!item || s.outcomes[queueItemId]) return;
      skippedRef.current.add(queueItemId);
      // 跳过：不记 answered、不写 review_log、不显示答案直接下一题
      dispatch({ type: 'skip', queueItemId });
      void client.skipQueueItem({ queueItemId }).catch(() => {
        /* 忽略网络失败：本地已跳过，下次刷新以服务端为准 */
      });
    },
    [client],
  );

  const goNext = useCallback(() => {
    const s = stateRef.current;
    if (!s.ready || s.wave) return;
    if (s.wavePending) {
      dispatch({ type: 'next' }); // 展示结算卡
      return;
    }
    const cur = s.items[s.index];
    if (!cur) return;
    if (!s.outcomes[cur.queueItemId]) {
      // 未作答就切到下一张：等价于「跳过」
      handleSkip(cur.queueItemId);
      return;
    }
    dispatch({ type: 'next' });
  }, [handleSkip]);

  const goPrev = useCallback(() => {
    dispatch({ type: 'prev' });
  }, []);

  const handleAnswer = useCallback(
    async (selected: string[], correct: boolean) => {
      const s = stateRef.current;
      const item = s.items[s.index];
      if (!item) return;
      const question = snapshotRef.current?.questions[item.questionId];
      if (!question) return;
      if (s.outcomes[item.queueItemId]) return; // 已作答，不重复提交
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      lastSubmitAtRef.current = nowMs();

      const elapsedRaw = Math.max(0, nowMs() - enteredAtRef.current);
      const elapsedMs = Math.min(MAX_REQUEST_ELAPSED_MS, Math.round(elapsedRaw));
      const rating = ratingFromAnswer({
        correct,
        elapsedMs: elapsedRaw,
        expectedSeconds: question.expectedSeconds,
      });
      const idempotencyKey = newIdempotencyKey();
      const outcome: AnswerOutcome = {
        selected,
        correct,
        elapsedMs,
        rating,
        idempotencyKey,
        status: 'pending',
      };
      dispatch({ type: 'submitLocal', queueItemId: item.queueItemId, outcome });

      const request: ReviewRequest = {
        questionId: question.id,
        queueItemId: item.queueItemId,
        rating,
        correct,
        elapsedMs,
        idempotencyKey,
      };

      try {
        const res = await client.submitReview(request);
        dispatch({
          type: 'submitConfirmed',
          queueItemId: item.queueItemId,
          idempotencyKey,
          answered: res.today.answered,
          cap: res.today.cap,
          replayed: res.replayed === true,
        });
      } catch {
        // 失败 / 离线 → 入 outbox（localStorage 持久化），不阻塞上滑
        try {
          enqueueReview(request);
        } catch {
          /* ignore */
        }
        dispatch({ type: 'submitQueued', queueItemId: item.queueItemId });
      } finally {
        submittedRef.current = false;
        setSubmitting(false);
      }
    },
    [client],
  );

  const handlePin = useCallback(
    async (nextPinned: boolean) => {
      const s = stateRef.current;
      const item = s.items[s.index];
      const question = item ? snapshotRef.current?.questions[item.questionId] : undefined;
      if (!question) return;
      pinsTouchedRef.current = true;
      const existing =
        pinsRef.current.find((p) => p.targetType === 'question' && p.targetId === question.id) ?? null;
      try {
        if (nextPinned && !existing) {
          const res = await client.createPin({ targetType: 'question', targetId: question.id });
          setPins((prev) => (prev.some((p) => p.id === res.pin.id) ? prev : [...prev, res.pin]));
        } else if (!nextPinned && existing) {
          await client.deletePin(existing.id);
          setPins((prev) => prev.filter((p) => p.id !== existing.id));
        }
      } catch {
        /* 图钉操作失败：保持原状态 */
      }
    },
    [client],
  );

  /* ---------------- 键盘：↑/↓ 或 j/k 切换（1–4 由 FeedCard 处理） ---------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  /* ---------------- 触屏竖向 swipe（阈值 60px；提交后 300ms 防误触） ---------------- */

  const touchStartYRef = useRef<number | null>(null);

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = event.touches[0]?.clientY ?? null;
  }, []);

  const onTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      const startY = touchStartYRef.current;
      touchStartYRef.current = null;
      if (startY === null) return;
      if (nowMs() - lastSubmitAtRef.current < SWIPE_LOCK_MS) return; // 防误触
      const endY = event.changedTouches[0]?.clientY;
      if (typeof endY !== 'number') return;
      const deltaY = endY - startY;
      if (deltaY <= -SWIPE_THRESHOLD_PX) goNext();
      else if (deltaY >= SWIPE_THRESHOLD_PX) goPrev();
    },
    [goNext, goPrev],
  );

  /* ---------------- 渲染 ---------------- */

  const staleBanner = content.isStale ? (
    <div className={styles.staleBanner} role="status" data-testid="feed-stale-banner">
      内容为缓存版本
    </div>
  ) : null;

  // 1) 内容加载器：无快照且未就绪
  if (contentBlocking(content)) {
    if (content.status === 'error') {
      return (
        <div className={styles.page} data-testid="feed-page">
          {staleBanner}
          <div className={styles.centerBox} data-testid="feed-content-error" role="alert">
            <p className={styles.centerTitle}>内容加载失败</p>
            <p className={styles.centerText}>{content.error ?? '内容仓库暂不可用'}</p>
            <button
              type="button"
              className={styles.primaryButton}
              data-testid="feed-content-retry"
              onClick={() => content.refresh()}
            >
              重试
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className={styles.page} data-testid="feed-page">
        <div className={styles.centerBox} role="status" data-testid="feed-loading">
          加载中…
        </div>
      </div>
    );
  }

  // 2) 今日队列装载 / 错误
  if (!state.ready) {
    if (todayError) {
      return (
        <div className={styles.page} data-testid="feed-page">
          {staleBanner}
          <div className={styles.centerBox} data-testid="feed-error" role="alert">
            <p className={styles.centerTitle}>
              {todayError.unauthorized ? '请先登录后查看今日推流' : '今日队列加载失败'}
            </p>
            <p className={styles.centerText}>{todayError.message}</p>
            {todayError.unauthorized ? (
              <a className={styles.primaryButton} href="/login" data-testid="feed-login-link">
                去登录
              </a>
            ) : (
              <button
                type="button"
                className={styles.primaryButton}
                data-testid="feed-retry"
                onClick={() => setReloadTick((n) => n + 1)}
              >
                重试
              </button>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className={styles.page} data-testid="feed-page">
        {staleBanner}
        <div className={styles.centerBox} role="status" data-testid="feed-loading">
          {todayLoading ? '加载中…' : '加载中…'}
        </div>
      </div>
    );
  }

  /* --- 主内容 --- */

  let body: ReactNode;
  let showNav = true;

  if (state.wave) {
    // 3) 波次结算卡
    body = (
      <WaveSummaryCard
        summary={state.wave}
        onContinue={() => dispatch({ type: 'continueWave' })}
      />
    );
    showNav = false;
  } else if (!currentItem) {
    // 4) 空态：队列清空
    body = (
      <div className={styles.emptyBox} data-testid="feed-empty">
        <p className={styles.emptyTitle}>今日 {state.cap} 已做完，去学科页逛逛</p>
        <a className={styles.primaryButton} href="/subjects/accounting" data-testid="feed-empty-link">
          去学科页
        </a>
      </div>
    );
  } else if (!currentQuestion) {
    // 题目不在内容仓库（等待跳过 effect 生效）或内容尚未就绪：占位，不崩溃
    body = (
      <div className={styles.centerBox} role="status" data-testid="feed-skipping-missing">
        正在跳过缺失题目…
      </div>
    );
  } else {
    // 5) 当前卡片
    body = (
      <FeedCard
        key={currentItem.queueItemId}
        item={currentItem}
        question={currentQuestion}
        state={currentItem.state}
        elapsedMs={Math.max(0, nowMs() - enteredAtRef.current)}
        pin={currentPin}
        kpTitle={currentKp?.title ?? null}
        kpSources={currentKp?.sources ?? null}
        outcome={currentOutcome}
        submitting={submitting}
        position={state.index + 1}
        total={state.items.length}
        onAnswer={(selected, correct) => {
          void handleAnswer(selected, correct);
        }}
        onNext={goNext}
        onSkip={() => handleSkip(currentItem.queueItemId)}
        onPin={(nextPinned) => {
          void handlePin(nextPinned);
        }}
      />
    );
  }

  return (
    <div className={styles.page} data-testid="feed-page">
      {staleBanner}
      <div
        className={styles.stage}
        data-testid="feed-stage"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {body}
      </div>

      {showNav ? (
        <nav className={styles.nav} aria-label="题目切换" data-testid="feed-nav">
          <button
            type="button"
            className={styles.navButton}
            data-testid="feed-nav-prev"
            disabled={state.index === 0}
            onClick={goPrev}
          >
            上一题
          </button>
          <span className={styles.progress} data-testid="feed-progress">
            {state.answered} / {state.cap}
          </span>
          <button
            type="button"
            className={styles.navButton}
            data-testid="feed-nav-next"
            disabled={state.index >= state.items.length}
            onClick={goNext}
          >
            下一题
          </button>
        </nav>
      ) : null}
    </div>
  );
}

export default FeedPage;
