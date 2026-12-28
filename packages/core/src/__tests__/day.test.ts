import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  SHANGHAI_OFFSET_MS,
  addDays,
  compareDayKey,
  dayEndUtc,
  dayStartUtc,
  isoWeekWindow,
  toDayKey,
} from '../day';

describe('03 §9 day：toDayKey 跨日界（15:59:59Z / 16:00:00Z）', () => {
  it('15:59:59Z 仍是北京当日（2026-12-28）', () => {
    expect(toDayKey(new Date('2026-12-28T15:59:59.000Z'))).toBe('2026-12-28');
    expect(toDayKey(new Date('2026-12-28T15:59:59.999Z'))).toBe('2026-12-28');
  });

  it('16:00:00Z 进入北京次日（2026-12-29）', () => {
    expect(toDayKey(new Date('2026-12-28T16:00:00.000Z'))).toBe('2026-12-29');
  });

  it('北京 00:00:00 对应前一日 16:00:00Z（跨月/跨年同样成立）', () => {
    expect(toDayKey(new Date('2026-12-31T16:00:00.000Z'))).toBe('2027-01-01');
    expect(toDayKey(new Date('2027-01-01T15:59:59.000Z'))).toBe('2027-01-01');
    expect(toDayKey(new Date('2027-01-01T16:00:00.000Z'))).toBe('2027-01-02');
  });

  it('跨闰日：2028-02-28T16:00:00Z 是北京 2028-02-29', () => {
    expect(toDayKey(new Date('2028-02-28T15:59:59.000Z'))).toBe('2028-02-28');
    expect(toDayKey(new Date('2028-02-28T16:00:00.000Z'))).toBe('2028-02-29');
  });

  it('固定时钟 2026-12-28T02:00:00Z（北京 10:00）→ 2026-12-28', () => {
    expect(toDayKey(new Date('2026-12-28T02:00:00.000Z'))).toBe('2026-12-28');
  });

  it('偏移常量：DAY_MS = 86_400_000，SHANGHAI_OFFSET_MS = 8h', () => {
    expect(DAY_MS).toBe(86_400_000);
    expect(SHANGHAI_OFFSET_MS).toBe(28_800_000);
  });
});

describe('03 §9 day：dayStartUtc / dayEndUtc', () => {
  it('dayStartUtc = 前一日 16:00:00Z（北京 00:00）', () => {
    expect(dayStartUtc('2026-12-28').toISOString()).toBe('2026-12-27T16:00:00.000Z');
    expect(dayStartUtc('2027-01-01').toISOString()).toBe('2026-12-31T16:00:00.000Z');
  });

  it('dayEndUtc = 当日 16:00:00Z（北京次日 00:00），与 dayStartUtc 相差 24h', () => {
    expect(dayEndUtc('2026-12-28').toISOString()).toBe('2026-12-28T16:00:00.000Z');
    expect(dayEndUtc('2026-12-28').getTime() - dayStartUtc('2026-12-28').getTime()).toBe(DAY_MS);
  });

  it('dayEndUtc(dayKey) === dayStartUtc(addDays(dayKey, 1))', () => {
    expect(dayEndUtc('2026-12-31').getTime()).toBe(dayStartUtc(addDays('2026-12-31', 1)).getTime());
  });

  it('dayStartUtc → toDayKey 还原原 dayKey', () => {
    expect(toDayKey(dayStartUtc('2026-12-28'))).toBe('2026-12-28');
    expect(toDayKey(new Date(dayEndUtc('2026-12-28').getTime() - 1))).toBe('2026-12-28');
    expect(toDayKey(dayEndUtc('2026-12-28'))).toBe('2026-12-29');
  });

  it('非法 dayKey 抛 RangeError（格式错误 / 不存在的日历日）', () => {
    expect(() => dayStartUtc('2026-2-3')).toThrow(RangeError);
    expect(() => dayStartUtc('2026-02-30')).toThrow(RangeError);
    expect(() => dayStartUtc('2027-02-29')).toThrow(RangeError);
    expect(() => dayEndUtc('not-a-day')).toThrow(RangeError);
  });
});

describe('03 §9 day：addDays 跨月/跨年/跨闰年', () => {
  it('跨年：2026-12-31 +1 = 2027-01-01；-1 回到 2026-12-30', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-12-31', -1)).toBe('2026-12-30');
  });

  it('跨月：2026-12-28 +5 = 2027-01-02；-5 = 2026-12-23', () => {
    expect(addDays('2026-12-28', 5)).toBe('2027-01-02');
    expect(addDays('2026-12-28', -5)).toBe('2026-12-23');
  });

  it('平年 2 月：2027-02-28 +1 = 2027-03-01', () => {
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('闰年：2028-02-28 +1 = 2028-02-29；2028-02-29 +1 = 2028-03-01', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', -1)).toBe('2028-02-28');
  });

  it('跨闰年：2028-02-29 +365 = 2029-02-28；+366 = 2029-03-01', () => {
    expect(addDays('2028-02-29', 365)).toBe('2029-02-28');
    expect(addDays('2028-02-29', 366)).toBe('2029-03-01');
  });

  it('n = 0 返回原 dayKey', () => {
    expect(addDays('2026-12-28', 0)).toBe('2026-12-28');
  });
});

describe('03 §9 day：isoWeekWindow', () => {
  it('2026-12-28（周一）→ 2026-12-28..2027-01-03', () => {
    expect(isoWeekWindow('2026-12-28')).toEqual({
      fromDayKey: '2026-12-28',
      toDayKey: '2027-01-03',
    });
  });

  it('2026-12-31（周四）→ 2026-12-28..2027-01-03', () => {
    expect(isoWeekWindow('2026-12-31')).toEqual({
      fromDayKey: '2026-12-28',
      toDayKey: '2027-01-03',
    });
  });

  it('2027-01-03（周日）→ 2026-12-28..2027-01-03', () => {
    expect(isoWeekWindow('2027-01-03')).toEqual({
      fromDayKey: '2026-12-28',
      toDayKey: '2027-01-03',
    });
  });

  it('2027-01-04（周一）→ 2027-01-04..2027-01-10', () => {
    expect(isoWeekWindow('2027-01-04')).toEqual({
      fromDayKey: '2027-01-04',
      toDayKey: '2027-01-10',
    });
  });

  it('周窗口恒为 7 天（周一..周日）', () => {
    const window = isoWeekWindow('2026-07-15');
    expect(window.fromDayKey).toBe('2026-07-13');
    expect(window.toDayKey).toBe('2026-07-19');
    expect(addDays(window.fromDayKey, 6)).toBe(window.toDayKey);
  });
});

describe('03 §9 day：compareDayKey', () => {
  it('小于 / 大于 / 相等', () => {
    expect(compareDayKey('2026-12-28', '2026-12-29')).toBe(-1);
    expect(compareDayKey('2026-12-29', '2026-12-28')).toBe(1);
    expect(compareDayKey('2026-12-28', '2026-12-28')).toBe(0);
  });

  it('跨年比较：2027-01-01 > 2026-12-31', () => {
    expect(compareDayKey('2027-01-01', '2026-12-31')).toBe(1);
    expect(compareDayKey('2026-12-31', '2027-01-01')).toBe(-1);
  });
});
