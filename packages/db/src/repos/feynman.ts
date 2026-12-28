/**
 * 第二轮（08 §4）：费曼讲解笔记（feynman_notes）。
 *
 * review 为 jsonb（可空）：客户端保存的 AI 复盘结果或服务端 /api/feynman/review 的返回。
 */
import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { FeynmanNoteRow } from '../types';

export async function insertFeynmanNote(
  db: SqlExecutor,
  input: {
    userId: string;
    kpId: string;
    text: string;
    score: number | null;
    review: unknown;
    createdAt: string;
  },
): Promise<{ id: string; created_at: string | Date } | null> {
  const rows = await db.query<{ id: string; created_at: string | Date }>(SQL.feynmanNoteInsert, [
    input.userId,
    input.kpId,
    input.text,
    input.score,
    input.review === null || input.review === undefined ? null : JSON.stringify(input.review),
    input.createdAt,
  ]);
  return rows[0] ?? null;
}

export async function listFeynmanNotes(
  db: SqlExecutor,
  input: { userId: string; kpId: string | null; limit: number },
): Promise<FeynmanNoteRow[]> {
  return db.query<FeynmanNoteRow>(SQL.feynmanNoteList, [input.userId, input.kpId, input.limit]);
}
