import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';

export type FeedEventType = 'impression' | 'dwell' | 'submit' | 'skip' | 'wave_end';

export async function insertFeedEvent(
  db: SqlExecutor,
  input: {
    userId: string;
    questionId: string;
    queueItemId: string | null;
    eventType: FeedEventType;
    dwellMs: number | null;
    dayKey: string;
    now: string;
  },
): Promise<{ id: string }> {
  const rows = await db.query<{ id: string }>(SQL.feedInsert, [
    input.userId,
    input.questionId,
    input.queueItemId,
    input.eventType,
    input.dwellMs,
    input.dayKey,
    input.now,
  ]);
  return rows[0];
}
