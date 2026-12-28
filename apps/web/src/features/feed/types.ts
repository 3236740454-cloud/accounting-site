import type { Rating } from '@accounting/contracts';

/** 一次作答的本地状态：pending=请求中；confirmed=服务端已生效；queued=失败已入 outbox。 */
export type AnswerStatus = 'pending' | 'confirmed' | 'queued';

/** 一道题作答后的展示快照（FeedCard outcome / 只读回看都读它）。 */
export interface AnswerOutcome {
  selected: string[];
  correct: boolean;
  elapsedMs: number;
  rating: Rating;
  idempotencyKey: string;
  status: AnswerStatus;
  /** 服务端是否返回 replayed:true（outbox 重放 / 重复提交）。 */
  replayed?: boolean;
}

/** 15 题波次结算卡数据（05 §4.3）。 */
export interface WaveSummaryData {
  /** floor(answeredToday / 15) */
  waveIndex: number;
  /** 本波计入的提交数 */
  total: number;
  /** 本波答对数 */
  correct: number;
  /** 本波平均用时 ms */
  avgElapsedMs: number;
  answeredToday: number;
  cap: number;
}

/** onAnswered 的附加信息（TopBar 圆环只需要第一个参数 answeredToday）。 */
export interface FeedAnsweredInfo {
  questionId?: string;
  queueItemId?: string;
  correct?: boolean;
  replayed?: boolean;
}
