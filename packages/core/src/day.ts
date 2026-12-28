/**
 * 日界与日期工具（03 §1，Asia/Shanghai 固定 UTC+8，无夏令时）。
 * 所有函数均为纯函数：时间一律由入参传入，不读取系统时钟。
 */
import type { DayKey } from '@accounting/contracts';

/** 一天的毫秒数。 */
export const DAY_MS = 86_400_000;
/** Asia/Shanghai 相对 UTC 的固定偏移（UTC+8，中国无夏令时）。 */
export const SHANGHAI_OFFSET_MS = 8 * 3_600_000;

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const shanghaiDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

interface CivilDate {
  y: number;
  m: number;
  d: number;
}

/** 解析并校验 YYYY-MM-DD；非法日期（如 2026-02-30）抛 RangeError。 */
function parseDayKey(dayKey: string): CivilDate {
  const match = DAY_KEY_RE.exec(dayKey);
  if (!match) throw new RangeError(`invalid dayKey: ${dayKey}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new RangeError(`invalid calendar date: ${dayKey}`);
  }
  return { y, m, d };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function formatCivil(y: number, m: number, d: number): DayKey {
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/**
 * 北京时区下的 dayKey（YYYY-MM-DD）。
 * 边界：北京 00:00 = 前一日 16:00:00Z；故 15:59:59Z 仍属前一日，16:00:00Z 进入次日。
 */
export function toDayKey(now: Date): DayKey {
  const parts = shanghaiDayFormatter.formatToParts(now);
  let y = '';
  let m = '';
  let d = '';
  for (const part of parts) {
    if (part.type === 'year') y = part.value;
    else if (part.type === 'month') m = part.value;
    else if (part.type === 'day') d = part.value;
  }
  return `${y}-${m}-${d}`;
}

/** 该 dayKey 的北京 00:00:00 对应的 UTC 时刻（= 前一日 16:00:00Z）。 */
export function dayStartUtc(dayKey: DayKey): Date {
  const { y, m, d } = parseDayKey(dayKey);
  return new Date(Date.UTC(y, m - 1, d) - SHANGHAI_OFFSET_MS);
}

/** 该 dayKey 的北京 24:00:00（即次日 00:00）对应的 UTC 时刻。 */
export function dayEndUtc(dayKey: DayKey): Date {
  return new Date(dayStartUtc(dayKey).getTime() + DAY_MS);
}

/**
 * 日期加减 n 天（n 可为负）。
 * 以 UTC 正午为锚点加减整天，避免任何 DST/偏移类边界问题，再读回 UTC 年月日。
 */
export function addDays(dayKey: DayKey, n: number): DayKey {
  const { y, m, d } = parseDayKey(dayKey);
  const shifted = new Date(Date.UTC(y, m - 1, d, 12) + n * DAY_MS);
  return formatCivil(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/**
 * 该 dayKey 所在的 ISO 周（周一..周日）对应的起止 dayKey。
 */
export function isoWeekWindow(dayKey: DayKey): { fromDayKey: DayKey; toDayKey: DayKey } {
  const { y, m, d } = parseDayKey(dayKey);
  // UTC 正午的星期几：0=周日 .. 6=周六
  const dow = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  const sinceMonday = (dow + 6) % 7;
  const fromDayKey = addDays(dayKey, -sinceMonday);
  const toDayKeyValue = addDays(fromDayKey, 6);
  return { fromDayKey, toDayKey: toDayKeyValue };
}

/** dayKey 字典序比较：a<b → -1，a>b → 1，相等 → 0。 */
export function compareDayKey(a: DayKey, b: DayKey): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
