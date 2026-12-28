import type { SubjectId } from '@accounting/contracts';
import type { ContentSnapshot } from '../../lib/content';

/** 学科中文名回退表（内容快照的 subjects 优先）。 */
export const SUBJECT_LABELS: Record<SubjectId, string> = {
  accounting: '会计',
  audit: '审计',
  fm: '财管',
  tax: '税法',
  law: '经济法',
  'strategy-risk': '战略',
  comprehensive: '综合素质',
};

export function subjectLabel(subject: string, snapshot: ContentSnapshot | null): string {
  const found = snapshot?.subjects.find((s) => s.id === subject);
  if (found?.title) return found.title;
  return SUBJECT_LABELS[subject as SubjectId] ?? subject;
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** 确定性时间格式：MM-DD HH:mm（本地时区），用于列表/详情里的日期展示。 */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 学习时长：ms → 「X 小时 Y 分」/「Y 分钟」/「不到 1 分钟」。 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return '不到 1 分钟';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} 分钟`;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

/** 0..1 → 百分比整数文案（非法值视为 0）。 */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '0%';
  return `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}

/** 解析 YYYY-MM-DD 为本地零点时间戳；非法返回 null。 */
export function dayKeyToMs(dayKey: string | null | undefined): number | null {
  if (!dayKey) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

/** 把 ISO 时间换算成相对 dayKey 的天数偏移（用于曲线标记）；非 [0, maxDay] 返回 null。 */
export function markDayIndex(dayKey: string | null | undefined, atIso: string, maxDay = 30): number | null {
  const base = dayKeyToMs(dayKey);
  const at = new Date(atIso);
  if (base === null || Number.isNaN(at.getTime())) return null;
  const atDay = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const diff = Math.round((atDay - base) / 86400000);
  if (diff < 0 || diff > maxDay) return null;
  return diff;
}
