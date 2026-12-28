/**
 * 推流排序纯函数（03 §5）：确定性、无随机、无隐式时钟。
 * finalScore = 0.45·dueUrgency + 0.20·difficultyFit + 0.20·interest + 0.15·freshness。
 */
import type { CardStateDTO, QueueItemDTO, QuestionDTO, SettingsDTO } from '@accounting/contracts';

const EPSILON = 1e-9;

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

const DEFAULT_DUE_URGENCY = 0.6;
const INTEREST_PINNED = 1;
const INTEREST_DEFAULT = 0.4;
const FRESHNESS_NEW = 1;
const FRESHNESS_DEFAULT = 0.2;

export interface RankScore {
  dueUrgency: number;
  difficultyFit: number;
  interest: number;
  freshness: number;
  finalScore: number;
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function cmpStr(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** 浮点降序：|a-b| <= EPSILON 视为相等。 */
function descWithEps(a: number, b: number): number {
  if (Math.abs(a - b) <= EPSILON) return 0;
  return b - a;
}

/** 单条输入的四个分项与加权总分（供测试断言每条权重贡献）。 */
export function scoreRankItem(entry: RankInputItem, ctx: RankContext): RankScore {
  const { item, question, state } = entry;

  const dueUrgency =
    state !== null && state.nextDueAt !== null
      ? clamp01((ctx.now.getTime() - Date.parse(state.nextDueAt)) / DUE_URGENCY_WINDOW_MS)
      : DEFAULT_DUE_URGENCY;

  const difficultyFit = 1 - Math.abs(question.difficulty - 3) / 2;

  const isPinned =
    ctx.pinIds.has(item.questionId) ||
    ctx.pinIds.has(question.id) ||
    question.kpIds.some((kpId) => ctx.pinIds.has(kpId));
  const interest = isPinned ? INTEREST_PINNED : INTEREST_DEFAULT;

  const freshness = item.origin === 'new' ? FRESHNESS_NEW : FRESHNESS_DEFAULT;

  const finalScore =
    RANK_WEIGHTS.dueUrgency * dueUrgency +
    RANK_WEIGHTS.difficultyFit * difficultyFit +
    RANK_WEIGHTS.interest * interest +
    RANK_WEIGHTS.freshness * freshness;

  return { dueUrgency, difficultyFit, interest, freshness, finalScore };
}

/**
 * 03 §5：finalScore = 0.45·due + 0.20·difficultyFit + 0.20·interest + 0.15·freshness。
 * 纯函数、确定性；waveIndex 变化时调用方整队重排。
 * 排序：finalScore desc → dueUrgency desc → questionId asc（浮点比较容差 1e-9）。
 */
export function rankQueue(items: RankInputItem[], ctx: RankContext): RankInputItem[] {
  const scored = items.map((entry) => ({ entry, score: scoreRankItem(entry, ctx) }));
  scored.sort((a, b) => {
    const byFinal = descWithEps(a.score.finalScore, b.score.finalScore);
    if (byFinal !== 0) return byFinal;
    const byDue = descWithEps(a.score.dueUrgency, b.score.dueUrgency);
    if (byDue !== 0) return byDue;
    return cmpStr(a.entry.item.questionId, b.entry.item.questionId);
  });
  return scored.map((row) => row.entry);
}
