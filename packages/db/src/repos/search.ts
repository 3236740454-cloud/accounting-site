import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';

export async function insertSearchLog(
  db: SqlExecutor,
  input: { userId: string; query: string; normalized: string; dayKey: string; now: string },
): Promise<{ id: string }> {
  const rows = await db.query<{ id: string }>(SQL.searchInsert, [
    input.userId,
    input.query,
    input.normalized,
    input.dayKey,
    input.now,
  ]);
  return rows[0];
}

export async function recentSearches(
  db: SqlExecutor,
  input: { userId: string; fromDayKey: string; toDayKey: string; limit: number },
): Promise<Array<{ query: string; count: number; last_at: string | Date | null }>> {
  const rows = await db.query<{ query: string; count: number | string; last_at: string | Date | null }>(
    SQL.searchRecentAgg,
    [input.userId, input.fromDayKey, input.toDayKey, input.limit],
  );
  return rows.map((r) => ({ query: r.query, count: Number(r.count), last_at: r.last_at ?? null }));
}
