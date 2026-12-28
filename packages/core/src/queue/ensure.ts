import type {
  CardStateDTO,
  QueueOrigin,
  QueueStatus,
  SettingsDTO,
  SubjectId,
} from '@accounting/contracts';
import { NotImplementedError } from '../errors';

export interface QueueItem {
  id: string;
  questionId: string;
  origin: QueueOrigin;
  dayKey: string;
  status: QueueStatus;
  position: number;
  createdAt: string;
}

export interface QueueCandidate {
  questionId: string;
  subject: SubjectId;
  difficulty: number;
  examWeight: number;
  kpIds: string[];
}

export interface EnsureQueueInput {
  dayKey: string;
  settings: SettingsDTO;
  /** 当前已存在的 pending 项（任意 dayKey，I-04 跨日保留语义）。 */
  pending: QueueItem[];
  /** 今日已入队项（任意状态）。 */
  todayItems: QueueItem[];
  answeredTodayQuestionIds: string[];
  states: Record<string, CardStateDTO>;
  candidates: QueueCandidate[];
  now: Date;
}

export interface QueueInsertion {
  questionId: string;
  origin: 'review' | 'new';
  priority: number;
}

export interface EnsureQueueOutput {
  toInsert: QueueInsertion[];
  /** 需要置为 evicted 的队列项 id（仅在 recallMode=false 且超预算时非空）。 */
  toEvict: string[];
}

/**
 * 03 §4 纯函数：给定当日状态，计算应插入与应淘汰的队列项。
 * I-06：同 (user, dayKey) 幂等；I-04：回忆模式开启时永不淘汰 pending。
 */
export function ensureQueue(_input: EnsureQueueInput): EnsureQueueOutput {
  throw new NotImplementedError('ensureQueue');
}

/** 03 测试与 07 T02 验收使用的别名。 */
export const ensureDailyQueue = ensureQueue;
