import type { DayKey } from '@accounting/contracts';
import { NotImplementedError } from './errors';

export const DAY_MS = 86_400_000;
export const SHANGHAI_OFFSET_MS = 8 * 3_600_000;

/** 03 §1：任意 UTC 时刻 → 服务端 Asia/Shanghai 日界 YYYY-MM-DD。 */
export function toDayKey(_now: Date): DayKey {
  throw new NotImplementedError('toDayKey');
}

/** dayKey（Asia/Shanghai 00:00:00）对应的 UTC 时刻。 */
export function dayStartUtc(_dayKey: DayKey): Date {
  throw new NotImplementedError('dayStartUtc');
}

/** dayKey 对应的 UTC 上界（次日 00:00:00 Asia/Shanghai，开区间）。 */
export function dayEndUtc(_dayKey: DayKey): Date {
  throw new NotImplementedError('dayEndUtc');
}

export function addDays(_dayKey: DayKey, _n: number): DayKey {
  throw new NotImplementedError('addDays');
}

/** ISO 周窗口：周一 00:00（上海）→ 周日 23:59:59（上海）。 */
export function isoWeekWindow(_dayKey: DayKey): { fromDayKey: DayKey; toDayKey: DayKey } {
  throw new NotImplementedError('isoWeekWindow');
}

export function compareDayKey(_a: DayKey, _b: DayKey): number {
  throw new NotImplementedError('compareDayKey');
}
