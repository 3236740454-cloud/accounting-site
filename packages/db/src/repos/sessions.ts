import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { SessionUserRow } from '../types';

export async function insertSession(
  db: SqlExecutor,
  input: { userId: string; tokenHash: string; expiresAt: string; now: string },
): Promise<{ id: string }> {
  const rows = await db.query<{ id: string }>(SQL.sessionsInsert, [
    input.userId,
    input.tokenHash,
    input.expiresAt,
    input.now,
  ]);
  return rows[0];
}

export async function resolveSession(
  db: SqlExecutor,
  input: { tokenHash: string; now: string },
): Promise<SessionUserRow | null> {
  const rows = await db.query<SessionUserRow>(SQL.sessionsResolve, [input.tokenHash, input.now]);
  return rows[0] ?? null;
}

export async function revokeSession(
  db: SqlExecutor,
  input: { tokenHash: string; now: string },
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(SQL.sessionsRevoke, [input.tokenHash, input.now]);
  return rows.length > 0;
}
