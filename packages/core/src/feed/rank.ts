import type { CardStateDTO, QueueItemDTO, QuestionDTO, SettingsDTO } from '@accounting/contracts';
import { NotImplementedError } from '../errors';

export interface RankInputItem {
  item: QueueItemDTO;
  question: QuestionDTO;
  state: CardStateDTO | null;
}

export interface RankContext {
  settings: SettingsDTO;
  /** 当前用户已 pin 的 questionId / kpId 集合。 */
  pinIds: ReadonlySet<string>;
  now: Date;
  waveIndex?: number;
}

export const RANK_WEIGHTS = {
  dueUrgency: 0.45,
  difficultyFit: 0.2,
  interest: 0.2,
  freshness: 0.15,
} as const;

export const DUE_URGENCY_WINDOW_MS = 48 * 3_600_000;

/**
 * 03 §5：finalScore = 0.45·due + 0.20·difficultyFit + 0.20·interest + 0.15·freshness。
 * 纯函数、确定性；waveIndex 变化时调用方整队重排。
 */
export function rankQueue(_items: RankInputItem[], _ctx: RankContext): RankInputItem[] {
  throw new NotImplementedError('rankQueue');
}
