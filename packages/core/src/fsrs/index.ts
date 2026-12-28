import type { CardStateDTO, Rating } from '@accounting/contracts';
import { NotImplementedError } from '../errors';

/** 03 §2.1：CardState 与契约 CardStateDTO 为同一九字段结构。 */
export type CardState = CardStateDTO;

export interface FSRSConfig {
  requestRetention: number;
  maximumIntervalDays: number;
  enableFuzz: false;
}

export const DEFAULT_FSRS_CONFIG: FSRSConfig = Object.freeze({
  requestRetention: 0.9,
  maximumIntervalDays: 36500,
  enableFuzz: false,
});

export interface SchedulePreviewItem {
  rating: Rating;
  nextDueAt: string;
  intervalDays: number;
}

/** 按 ts-fsrs 调度一次；结果落到服务端 Asia/Shanghai 日粒度（D1–D5）。 */
export function schedule(
  _state: CardState | null,
  _rating: Rating,
  _now: Date,
  _cfg: FSRSConfig,
): CardState {
  throw new NotImplementedError('schedule');
}

export function preview(
  _state: CardState | null,
  _now: Date,
  _cfg: FSRSConfig,
): SchedulePreviewItem[] {
  throw new NotImplementedError('preview');
}

/** 03 §2.1：当前可提取率预测（供 UI 与统计使用）。 */
export function retrievability(_state: CardState | null, _now: Date): number {
  throw new NotImplementedError('retrievability');
}
