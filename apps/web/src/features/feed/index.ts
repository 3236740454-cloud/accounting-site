/**
 * features/feed 公开出口（T07 今日推流）。
 *
 * left-nav 接入方式：路由 `/` 渲染 `<FeedPage />`（或 default import）。
 *   - 可选 props：client / content / answeredToday / onAnswered（见 FeedPage.tsx 顶部注释）。
 *   - 默认使用真实 `api`（lib/api.ts）与 `useContent()`（lib/content.ts）。
 *   - URL `?mock=1`（或 VITE_FEED_MOCK=1）时启用内置 mock 客户端与 mock 内容，
 *     用于无 API 时开发演示；组件测试通过 props 注入 `createMockApi()`。
 */
export { FeedPage, SWIPE_LOCK_MS, SWIPE_THRESHOLD_PX, WAVE_SIZE } from './FeedPage';
export type { FeedPageProps } from './FeedPage';
export { default } from './FeedPage';

export { FeedCard } from './FeedCard';
export type { FeedCardProps } from './FeedCard';

export { WaveSummaryCard } from './WaveSummaryCard';
export type { WaveSummaryCardProps } from './WaveSummaryCard';

export type {
  AnswerOutcome,
  AnswerStatus,
  FeedAnsweredInfo,
  WaveSummaryData,
} from './types';

export {
  confidenceLevelLabel,
  formatConfidenceScore,
  formatCorrectAnswer,
  formatSeconds,
  isAnswerCorrect,
  subjectLabel,
} from './answers';

export { ratingFromAnswer, ratingFromAnswerFallback } from './rating';

export {
  createMockApi,
  isMockEnabled,
  MOCK_CONTENT_SNAPSHOT,
  MOCK_CONTENT_STATE,
  MOCK_QUESTIONS,
  mockApi,
} from './mock';
export type { CreateMockApiOptions, MockApi } from './mock';
