import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';

export async function dayCounts(
  db: SqlExecutor,
  input: { userId: string; dayKey: string },
): Promise<{ answered: number; correct: number }> {
  const rows = await db.query<{ answered: number | string; correct: number | string }>(
    SQL.statsDayCounts,
    [input.userId, input.dayKey],
  );
  const row = rows[0];
  return { answered: Number(row?.answered ?? 0), correct: Number(row?.correct ?? 0) };
}

export async function answeredDayKeys(db: SqlExecutor, userId: string): Promise<string[]> {
  const rows = await db.query<{ day_key: string | Date }>(SQL.statsAnsweredDayKeys, [userId]);
  return rows.map((r) => (typeof r.day_key === 'string' ? r.day_key.slice(0, 10) : r.day_key.toISOString().slice(0, 10)));
}

export async function weekReviewCounts(
  db: SqlExecutor,
  input: { userId: string; fromDayKey: string; toDayKey: string },
): Promise<Array<{ day_key: string; answered: number; correct: number }>> {
  const rows = await db.query<{ day_key: string | Date; answered: number | string; correct: number | string }>(
    SQL.statsWeekReviewCounts,
    [input.userId, input.fromDayKey, input.toDayKey],
  );
  return rows.map((r) => ({
    day_key: typeof r.day_key === 'string' ? r.day_key.slice(0, 10) : r.day_key.toISOString().slice(0, 10),
    answered: Number(r.answered),
    correct: Number(r.correct),
  }));
}

export async function questionAgg(
  db: SqlExecutor,
  userId: string,
): Promise<Array<{ question_id: string; attempts: number; wrong: number; last_wrong_at: string | Date | null }>> {
  const rows = await db.query<{
    question_id: string;
    attempts: number | string;
    wrong: number | string;
    last_wrong_at: string | Date | null;
  }>(SQL.statsQuestionAgg, [userId]);
  return rows.map((r) => ({
    question_id: r.question_id,
    attempts: Number(r.attempts),
    wrong: Number(r.wrong),
    last_wrong_at: r.last_wrong_at ?? null,
  }));
}

export async function topMistakes(
  db: SqlExecutor,
  input: { userId: string; limit: number },
): Promise<Array<{ question_id: string; wrong_count: number | string; last_wrong_at: string | Date | null }>> {
  return db.query(SQL.statsMistakes, [input.userId, input.limit]);
}
