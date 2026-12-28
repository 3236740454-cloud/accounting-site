import type {
  MistakesResponse,
  PinsResponse,
  QuestionStatsResponse,
  StatsToday,
  StatsWeek,
  TodayDTO,
} from '@accounting/contracts';
import type { ContentState } from '../../lib/content';

/**
 * 综合素质页面用到的 API 子集（结构化类型，lib/api.ts 的 `api` 可直接传入）。
 * 仅使用 lib/api.ts 现有方法与签名，不新增端点。
 */
export interface ComprehensiveApi {
  getPins: () => Promise<PinsResponse>;
  getStatsQuestions: (limit?: number) => Promise<QuestionStatsResponse>;
  getStatsWeek: () => Promise<StatsWeek>;
  getTodayQueue: () => Promise<TodayDTO>;
  getStatsToday: () => Promise<StatsToday>;
  getMistakes: (limit?: number) => Promise<MistakesResponse>;
}

/** 内容加载器状态（useContent() 的返回形状；mock 适配层提供同形状对象）。 */
export type ContentStateLike = Pick<ContentState, 'status' | 'snapshot' | 'error' | 'refresh'> & {
  isStale?: boolean;
};
