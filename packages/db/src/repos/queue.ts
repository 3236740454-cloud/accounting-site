import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { QueueItemRow, QueueJoinedRow, QuestionStateRow } from '../types';

export async function listPending(db: SqlExecutor, userId: string): Promise<QueueItemRow[]> {
  return db.query<QueueItemRow>(SQL.queuePending, [userId]);
}

export async function listTodayAll(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<QueueItemRow[]> {
  return db.query<QueueItemRow>(SQL.queueTodayAll, [input.userId, input.dayKey]);
}

export async function todayView(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<QueueJoinedRow[]> {
  return db.query<QueueJoinedRow>(SQL.queueTodayView, [input.userId, input.dayKey]);
}

export async function pendingByQuestion(
  db: SqlExecutor,
  input: { userId: string; questionId: string },
): Promise<QueueJoinedRow | null> {
  const rows = await db.query<QueueJoinedRow>(SQL.queuePendingByQuestion, [
    input.userId,
    input.questionId,
  ]);
  return rows[0] ?? null;
}

export async function answeredTodayIds(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<string[]> {
  const rows = await db.query<{ question_id: string }>(SQL.queueAnsweredToday, [
    input.userId,
    input.dayKey,
  ]);
  return rows.map((r) => r.question_id);
}

export async function listQuestionStates(
  db: SqlExecutor,
  userId: string,
): Promise<QuestionStateRow[]> {
  return db.query<QuestionStateRow>(SQL.queueStatesAll, [userId]);
}

export async function getQuestionState(
  db: SqlExecutor,
  input: { userId: string; questionId: string },
): Promise<QuestionStateRow | null> {
  const rows = await db.query<QuestionStateRow>(SQL.queueStateForQuestion, [
    input.userId,
    input.questionId,
  ]);
  return rows[0] ?? null;
}

export async function findQueueItem(
  db: SqlExecutor,
  input: { queueItemId: string; userId: string },
): Promise<QueueItemRow | null> {
  const rows = await db.query<QueueItemRow>(SQL.queueById, [input.queueItemId, input.userId]);
  return rows[0] ?? null;
}

export async function insertPending(
  db: SqlExecutor,
  input: {
    userId: string;
    questionId: string;
    dayKey: string;
    origin: string;
    position: number;
    now: string;
  },
): Promise<{ id: string; question_id: string } | null> {
  const rows = await db.query<{ id: string; question_id: string }>(SQL.queueInsertPending, [
    input.userId,
    input.questionId,
    input.dayKey,
    input.origin,
    input.position,
    input.now,
  ]);
  return rows[0] ?? null;
}

export async function evictQueueItem(
  db: SqlExecutor,
  input: { userId: string; queueItemId: string; now: string },
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(SQL.queueEvict, [
    input.userId,
    input.queueItemId,
    input.now,
  ]);
  return rows.length > 0;
}

export async function skipQueueItem(
  db: SqlExecutor,
  input: { userId: string; queueItemId: string; now: string },
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(SQL.queueSkip, [
    input.queueItemId,
    input.userId,
    input.now,
  ]);
  return rows.length > 0;
}
