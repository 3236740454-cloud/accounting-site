/**
 * 每日队列纯函数（03 §4，E1–E7）。
 * 无 I/O、无随机、无隐式时钟：now 由入参传入。
 */
import type {
  CardStateDTO,
  QueueOrigin,
  QueueStatus,
  SettingsDTO,
  SubjectId,
} from '@accounting/contracts';

const EPSILON = 1e-9;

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

/** 字典序比较（按 UTF-16 code unit，不依赖 locale）。 */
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

/** 浮点升序：|a-b| <= EPSILON 视为相等。 */
function ascWithEps(a: number, b: number): number {
  if (Math.abs(a - b) <= EPSILON) return 0;
  return a - b;
}

/**
 * 03 §4 纯函数：给定当日状态，计算应插入与应淘汰的队列项。
 * I-07：同 (user, dayKey) 重复调用不产生重复条目（new 还受每日配额约束，见 E5）；
 * I-04：回忆模式开启时永不淘汰 pending。
 */
export function ensureQueue(input: EnsureQueueInput): EnsureQueueOutput {
  const { settings, pending, todayItems, answeredTodayQuestionIds, states, candidates, now } = input;
  const cap = settings.dailyCap;

  // E1：自动名额只统计 origin ∈ {review, new} 的 pending（pin/search/mistake 不占预算）。
  const autoPending = pending.filter((p) => p.origin === 'review' || p.origin === 'new');
  let budget = cap - autoPending.length;

  // E2：仅当回忆模式关闭且超预算时，淘汰最早创建的自动 pending。
  const toEvict: string[] = [];
  if (!settings.recallMode && budget < 0) {
    const over = -budget;
    const ordered = [...autoPending].sort((a, b) => {
      const ta = Date.parse(a.createdAt);
      const tb = Date.parse(b.createdAt);
      if (ta !== tb) return ta - tb;
      return cmpStr(a.id, b.id);
    });
    for (const item of ordered.slice(0, over)) toEvict.push(item.id);
    budget = 0;
  }

  // E3：排除集 = 今日已入队 ∪ 全部 pending ∪ 今日已答。
  const excluded = new Set<string>();
  for (const item of todayItems) excluded.add(item.questionId);
  for (const item of pending) excluded.add(item.questionId);
  for (const qid of answeredTodayQuestionIds) excluded.add(qid);

  // E4：到期复习题（state 1/2/3 且 nextDueAt <= now）。
  const dueRows: Array<{ candidate: QueueCandidate; dueMs: number }> = [];
  for (const candidate of candidates) {
    if (excluded.has(candidate.questionId)) continue;
    const state = states[candidate.questionId];
    if (state === undefined) continue;
    if (state.state === 0) continue;
    if (state.nextDueAt === null) continue;
    const dueMs = Date.parse(state.nextDueAt);
    if (dueMs > now.getTime()) continue;
    dueRows.push({ candidate, dueMs });
  }
  dueRows.sort((a, b) => {
    if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
    const w = descWithEps(a.candidate.examWeight, b.candidate.examWeight);
    if (w !== 0) return w;
    return cmpStr(a.candidate.questionId, b.candidate.questionId);
  });
  const dueTake = Math.min(dueRows.length, Math.max(0, budget));

  // E5：新题（state 不存在或 state === 0）。
  const newC = candidates.filter((candidate) => {
    if (excluded.has(candidate.questionId)) return false;
    const state = states[candidate.questionId];
    return state === undefined || state.state === 0;
  });
  newC.sort((a, b) => {
    const w = descWithEps(a.examWeight, b.examWeight);
    if (w !== 0) return w;
    const d = ascWithEps(a.difficulty, b.difficulty);
    if (d !== 0) return d;
    return cmpStr(a.questionId, b.questionId);
  });
  // 每日新题配额：floor(C * newRatio) 是「今天一共能生成多少道新题」。
  // todayItems 中仍是 pending 或已 done 的 new 条目占配额（跳过/淘汰的可以补位）。
  // 没有这一步，重复调用 ensure 会一次次把新题补进来，直到 pending 顶满 cap，
  // 与 newRatio=40% 的语义和 I-07「重复调用不产生重复条目」相悖。
  const newGeneratedToday = todayItems.filter(
    (item) => item.origin === 'new' && (item.status === 'pending' || item.status === 'done'),
  ).length;
  // +EPSILON 防止 57.99999999999999 这类浮点误差被 floor 少算 1 个名额。
  const newDailyQuota = Math.max(
    0,
    Math.floor(cap * settings.newRatio + EPSILON) - newGeneratedToday,
  );
  const newBudget = Math.min(newDailyQuota, Math.max(0, budget - dueTake));
  const newTake = Math.min(newC.length, Math.max(0, newBudget));

  // E6：review 在前、new 在后；priority 为各自列表内序号。
  const toInsert: QueueInsertion[] = [];
  for (let i = 0; i < dueTake; i += 1) {
    toInsert.push({ questionId: dueRows[i].candidate.questionId, origin: 'review', priority: i });
  }
  for (let i = 0; i < newTake; i += 1) {
    toInsert.push({ questionId: newC[i].questionId, origin: 'new', priority: i });
  }

  // E7
  return { toInsert, toEvict };
}

/** 03 测试与 07 T02 验收使用的别名。 */
export const ensureDailyQueue = ensureQueue;
