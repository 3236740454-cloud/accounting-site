import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { StudySessionRow, StudyTimeDailyRow } from '../types';

export async function insertStudySession(
  db: SqlExecutor,
  input: { userId: string; now: string; dayKey: string },
): Promise<{ id: string; started_at: string; day_key: string }> {
  const rows = await db.query<{ id: string; started_at: string; day_key: string }>(
    SQL.studySessionInsert,
    [input.userId, input.now, input.dayKey],
  );
  return rows[0];
}

export async function getStudySession(
  db: SqlExecutor,
  input: { sessionId: string; userId: string },
): Promise<StudySessionRow | null> {
  const rows = await db.query<StudySessionRow>(SQL.studySessionGet, [input.sessionId, input.userId]);
  return rows[0] ?? null;
}

export async function heartbeatStudySession(
  db: SqlExecutor,
  input: { sessionId: string; userId: string; delta: number; now: string },
): Promise<{ id: string; active_ms: number | string } | null> {
  const rows = await db.query<{ id: string; active_ms: number | string }>(SQL.studySessionHeartbeat, [
    input.sessionId,
    input.userId,
    input.delta,
    input.now,
  ]);
  return rows[0] ?? null;
}

export async function touchStudySession(
  db: SqlExecutor,
  input: { sessionId: string; userId: string; now: string },
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(SQL.studySessionTouch, [
    input.sessionId,
    input.userId,
    input.now,
  ]);
  return rows.length > 0;
}

export async function endStudySession(
  db: SqlExecutor,
  input: { sessionId: string; userId: string; now: string; activeMs: number },
): Promise<{ id: string; active_ms: number | string; ended_at: string } | null> {
  const rows = await db.query<{ id: string; active_ms: number | string; ended_at: string }>(
    SQL.studySessionEnd,
    [input.sessionId, input.userId, input.now, input.activeMs],
  );
  return rows[0] ?? null;
}

export async function addDailyActive(
  db: SqlExecutor,
  input: { userId: string; dayKey: string; delta: number },
): Promise<number> {
  const rows = await db.query<{ active_ms: number | string }>(SQL.studyDailyAddActive, [
    input.userId,
    input.dayKey,
    input.delta,
  ]);
  return Number(rows[0]?.active_ms ?? 0);
}

export async function addDailySession(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<number> {
  const rows = await db.query<{ sessions_count: number }>(SQL.studyDailyAddSession, [
    input.userId,
    input.dayKey,
  ]);
  return Number(rows[0]?.sessions_count ?? 0);
}

export async function getDaily(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<StudyTimeDailyRow | null> {
  const rows = await db.query<StudyTimeDailyRow>(SQL.studyDailyGet, [input.userId, input.dayKey]);
  return rows[0] ?? null;
}

export async function listDailyRange(
  db: SqlExecutor,
  input: { userId: string; fromDayKey: string; toDayKey: string },
): Promise<StudyTimeDailyRow[]> {
  return db.query<StudyTimeDailyRow>(SQL.studyDailyRange, [
    input.userId,
    input.fromDayKey,
    input.toDayKey,
  ]);
}
