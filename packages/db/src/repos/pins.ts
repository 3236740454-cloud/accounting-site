import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { PinRow } from '../types';

export async function listPins(db: SqlExecutor, userId: string): Promise<PinRow[]> {
  return db.query<PinRow>(SQL.pinsList, [userId]);
}

export async function insertPin(
  db: SqlExecutor,
  input: { userId: string; targetType: 'question' | 'kp'; targetId: string; now: string },
): Promise<PinRow | null> {
  const rows = await db.query<PinRow>(SQL.pinsInsert, [
    input.userId,
    input.targetType,
    input.targetId,
    input.now,
  ]);
  return rows[0] ?? null;
}

export async function findPinByTarget(
  db: SqlExecutor,
  input: { userId: string; targetType: 'question' | 'kp'; targetId: string },
): Promise<PinRow | null> {
  const rows = await db.query<PinRow>(SQL.pinsByTarget, [
    input.userId,
    input.targetType,
    input.targetId,
  ]);
  return rows[0] ?? null;
}

export async function deletePin(
  db: SqlExecutor,
  input: { userId: string; pinId: string },
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(SQL.pinsDelete, [input.pinId, input.userId]);
  return rows.length > 0;
}
