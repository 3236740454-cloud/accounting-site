/**
 * 作答判定与展示辅助（feed 内纯函数，无 React 依赖）。
 * 判对规则（03 §3）：单选/多选题选项集合与 answer 完全一致；判断题布尔相等。
 */
import type { ConfidenceLevel, QuestionDTO, SubjectId } from '@accounting/contracts';
import { FIXTURE_SUBJECTS } from '@accounting/contracts';

const SUBJECT_TITLES: Record<string, string> = Object.fromEntries(
  FIXTURE_SUBJECTS.map((s) => [s.id, s.title]),
);

/** 学科 tag 中文名（未知学科回退为原 id）。 */
export function subjectLabel(subject: SubjectId | string): string {
  return SUBJECT_TITLES[subject] ?? subject;
}

const CONFIDENCE_LEVEL_LABELS: Record<ConfidenceLevel, string> = {
  verified: '已核验',
  review: '待复核',
  draft: '草稿',
};

export function confidenceLevelLabel(level: ConfidenceLevel | string): string {
  return CONFIDENCE_LEVEL_LABELS[level as ConfidenceLevel] ?? level;
}

/** 置信度百分比展示：0.888 → "88.8%"，1 → "100%"。 */
export function formatConfidenceScore(score: number): string {
  if (!Number.isFinite(score)) return '—';
  const pct = Math.max(0, Math.min(1, score)) * 100;
  return `${Number(pct.toFixed(1))}%`;
}

/** 毫秒 → 秒（1 位小数），如 8200 → "8.2"。 */
export function formatSeconds(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0.0';
  return (ms / 1000).toFixed(1);
}

/**
 * 把选项 key / 选项文本（如判断题的「正确」）归一化成选项的 canonical key。
 * 例如 answer 写了 "正确" 而选项 key 是 "T"，也会映射到 "T"。
 */
export function canonicalKeys(question: QuestionDTO, keys: readonly string[]): string[] {
  const lookup = new Map<string, string>();
  for (const opt of question.options) {
    lookup.set(opt.key, opt.key);
    lookup.set(opt.key.toLowerCase(), opt.key);
    lookup.set(opt.text.trim(), opt.key);
    lookup.set(opt.text.trim().toLowerCase(), opt.key);
  }
  const mapped = new Set<string>();
  for (const raw of keys) {
    if (typeof raw !== 'string') continue;
    const token = raw.trim();
    if (!token) continue;
    const hit =
      lookup.get(token) ?? lookup.get(token.toLowerCase()) ?? token;
    mapped.add(hit);
  }
  return Array.from(mapped).sort();
}

/** 判对：归一化后集合完全相等（判断题等价于布尔相等）。 */
export function isAnswerCorrect(question: QuestionDTO, selected: readonly string[]): boolean {
  const a = canonicalKeys(question, selected);
  const b = canonicalKeys(question, question.answer);
  if (a.length === 0 || a.length !== b.length) return false;
  return a.every((k, i) => k === b[i]);
}

/** 正确答案展示：单选/多选 "C. 运输途中的非正常损耗"；判断 "错误"。 */
export function formatCorrectAnswer(question: QuestionDTO): string {
  const keys = canonicalKeys(question, question.answer);
  return keys
    .map((k) => {
      const opt = question.options.find((o) => o.key === k);
      if (!opt) return k;
      return question.type === 'judge' ? opt.text : `${opt.key}. ${opt.text}`;
    })
    .join('；');
}

/** 题目全部来源（题 + KP），按 sourceId+locator 去重。 */
export function collectSources(
  question: QuestionDTO,
  kpSources?: readonly { sourceId: string; locator: string }[] | null,
): { sourceId: string; locator: string }[] {
  const seen = new Set<string>();
  const out: { sourceId: string; locator: string }[] = [];
  for (const s of [...(question.sources ?? []), ...(kpSources ?? [])]) {
    const key = `${s.sourceId}@${s.locator}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ sourceId: s.sourceId, locator: s.locator });
  }
  return out;
}
