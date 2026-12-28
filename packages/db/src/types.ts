/**
 * 行类型（snake_case，与 SQL 列一一对应）与领域映射（camelCase，对齐 contracts DTO 字段名）。
 */

export type TimestampInput = string | Date | null | undefined;

/** 把 neon/pg 可能返回的 Date 或 ISO 字符串归一为 ISO 字符串。 */
export function toIso(value: TimestampInput): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return value;
}

export function toIsoRequired(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

/* ------------------------------ row types ------------------------------ */

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  settings: unknown;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface UserListRow {
  id: string;
  settings: unknown;
}

export interface SessionUserRow {
  session_id: string;
  user_id: string;
  email: string;
  display_name: string;
  password_hash: string;
  settings: unknown;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface StudySessionRow {
  id: string;
  user_id: string;
  started_at: string | Date;
  last_seen_at: string | Date;
  ended_at: string | Date | null;
  active_ms: number | string;
  day_key: string | Date;
}

export interface StudyTimeDailyRow {
  user_id: string;
  day_key: string | Date;
  active_ms: number | string;
  question_ms: number | string;
  sessions_count: number;
  questions_answered: number;
  questions_correct: number;
}

export interface QuestionStateRow {
  user_id: string;
  question_id: string;
  state: number;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  last_review_at: string | Date | null;
  next_due_at: string | Date | null;
  elapsed_days: number;
  scheduled_days: number;
  last_rating: number | null;
  updated_at: string | Date;
}

export interface QueueItemRow {
  id: string;
  user_id: string;
  question_id: string;
  day_key: string | Date;
  origin: string;
  status: string;
  position: number;
  created_at: string | Date;
  done_at: string | Date | null;
  skipped_at: string | Date | null;
  evicted_at: string | Date | null;
}

export interface QueueJoinedRow extends QueueItemRow {
  qs_state: number | null;
  qs_stability: number | null;
  qs_difficulty: number | null;
  qs_reps: number | null;
  qs_lapses: number | null;
  qs_next_due_at: string | Date | null;
  qs_last_review_at: string | Date | null;
  qs_elapsed_days: number | null;
  qs_scheduled_days: number | null;
  qs_last_rating: number | null;
}

export interface ReviewLogRow {
  id: string;
  user_id: string;
  question_id: string;
  queue_item_id: string | null;
  rating: number;
  correct: boolean;
  elapsed_ms: number;
  day_key: string | Date;
  reviewed_at: string | Date;
  idempotency_key: string;
  state_before: unknown;
  state_after: unknown;
  result: unknown;
}

export interface SearchLogRow {
  id: string;
  user_id: string;
  query: string;
  normalized: string;
  day_key: string | Date;
  created_at: string | Date;
}

export interface PinRow {
  id: string;
  user_id: string;
  target_type: string;
  target_id: string;
  created_at: string | Date;
}

export interface FeedEventRow {
  id: string;
  user_id: string;
  question_id: string;
  queue_item_id: string | null;
  event_type: string;
  dwell_ms: number | null;
  day_key: string | Date;
  created_at: string | Date;
}

export interface ReviewCommitRow {
  log_id: string | null;
  result: unknown;
  done_id: string | null;
  gate_ok: number | string;
  prior_result: unknown;
  prior_user_id: string | null;
}

/* ----------------------------- domain types ---------------------------- */

/** 与 contracts CardStateDTOSchema 字段一致的卡片状态。 */
export interface CardState {
  state: 0 | 1 | 2 | 3;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  nextDueAt: string | null;
  lastReviewAt: string | null;
  elapsedDays: number;
  scheduledDays: number;
  lastRating: 1 | 2 | 3 | 4 | null;
}

export type QueueOrigin = 'review' | 'new' | 'pin' | 'search' | 'mistake';
export type QueueStatus = 'pending' | 'done' | 'skipped' | 'evicted';

export interface QueueItem {
  id: string;
  questionId: string;
  origin: QueueOrigin;
  dayKey: string;
  status: QueueStatus;
  position: number;
  createdAt: string;
  state: CardState | null;
}

export interface QueueCandidateState {
  questionId: string;
  /** 原始卡片状态（null=从未复习） */
  state: CardState | null;
  /** 用于 ensureQueue 排队的简化视图：state 数值 + 到期时间 */
  fsrsState: number | null;
  nextDueAt: string | null;
  reps: number;
  lapses: number;
}

/** day_key 列可能是 date 类型（pg 返回 'YYYY-MM-DD' 字符串或 Date），统一为 'YYYY-MM-DD'。 */
export function dayKeyOf(value: string | Date): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const y = value.getUTCFullYear();
  const m = String(value.getUTCMonth() + 1).padStart(2, '0');
  const d = String(value.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function cardStateFromRow(r: QuestionStateRow): CardState {
  return {
    state: r.state as CardState['state'],
    stability: Number(r.stability),
    difficulty: Number(r.difficulty),
    reps: r.reps,
    lapses: r.lapses,
    nextDueAt: toIso(r.next_due_at),
    lastReviewAt: toIso(r.last_review_at),
    elapsedDays: r.elapsed_days,
    scheduledDays: r.scheduled_days,
    lastRating: (r.last_rating === null ? null : r.last_rating) as CardState['lastRating'],
  };
}

export function queueItemFromRow(r: QueueJoinedRow | QueueItemRow): QueueItem {
  const j = r as Partial<QueueJoinedRow>;
  const hasState = typeof j.qs_state === 'number';
  return {
    id: r.id,
    questionId: r.question_id,
    origin: r.origin as QueueOrigin,
    dayKey: dayKeyOf(r.day_key),
    status: r.status as QueueStatus,
    position: r.position,
    createdAt: toIsoRequired(r.created_at),
    state: hasState
      ? {
          state: j.qs_state as CardState['state'],
          stability: Number(j.qs_stability),
          difficulty: Number(j.qs_difficulty),
          reps: j.qs_reps as number,
          lapses: j.qs_lapses as number,
          nextDueAt: toIso(j.qs_next_due_at),
          lastReviewAt: toIso(j.qs_last_review_at),
          elapsedDays: j.qs_elapsed_days as number,
          scheduledDays: j.qs_scheduled_days as number,
          lastRating: (j.qs_last_rating === null || j.qs_last_rating === undefined
            ? null
            : (j.qs_last_rating as CardState['lastRating'])),
        }
      : null,
  };
}

/** 把队列项行（含 LEFT JOIN question_state 的 qs_* 列）转成“带完整状态的已复习卡片”视图。 */
export function queueItemState(row: QueueJoinedRow): CardState | null {
  return queueItemFromRow(row).state;
}

export function pinFromRow(r: PinRow): {
  id: string;
  targetType: 'question' | 'kp';
  targetId: string;
  createdAt: string;
} {
  return {
    id: r.id,
    targetType: r.target_type as 'question' | 'kp',
    targetId: r.target_id,
    createdAt: toIsoRequired(r.created_at),
  };
}

export function searchRowToResult(r: {
  query: string;
  normalized?: string;
  count: number | string;
  last_at: string | Date | null;
}): { query: string; count: number; lastAt: string } {
  return {
    query: r.query,
    count: Number(r.count),
    lastAt: toIsoRequired(r.last_at ?? new Date(0)),
  };
}

/** 第二轮（08 §4）：forget_events 行。adjustments 是 ForgetAdjustment[] 的 jsonb。 */
export interface ForgetEventRow {
  id: string;
  user_id: string;
  kp_id: string;
  kind: 'forgot' | 'fuzzy';
  adjustments: unknown;
  created_at: string | Date;
  revoked_at: string | Date | null;
}

/** 第二轮（08 §4）：feynman_notes 行。review 是 FeynmanReviewResponse 的 jsonb（或 null）。 */
export interface FeynmanNoteRow {
  id: string;
  user_id: string;
  kp_id: string;
  text: string;
  score: number | string | null;
  review: unknown;
  created_at: string | Date;
}

/** "忘了"标记对单题 question_state 的前后快照（写进 forget_events.adjustments）。 */
export interface ForgetAdjustment {
  questionId: string;
  stabilityBefore: number;
  stabilityAfter: number;
  nextDueBefore: string | null;
  nextDueAfter: string | null;
  lapsesBefore: number;
  lapsesAfter: number;
}

/** 把 jsonb（驱动可能返回已解析对象，也可能返回 JSON 文本）归一为对象/数组；非法返回 null。 */
export function parseJsonColumn(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  return value;
}

export function feynmanNoteFromRow(r: FeynmanNoteRow): {
  id: string;
  kpId: string;
  text: string;
  score: number | null;
  review: unknown;
  createdAt: string;
} {
  return {
    id: r.id,
    kpId: r.kp_id,
    text: r.text,
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    review: parseJsonColumn(r.review),
    createdAt: toIsoRequired(r.created_at),
  };
}
