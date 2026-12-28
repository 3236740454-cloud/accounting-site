import { Hono } from 'hono';
import {
  FeynmanNoteCreateRequestSchema,
  FeynmanNotesQuerySchema,
  FeynmanReviewRequestSchema,
  FeynmanReviewResponseSchema,
  type FeynmanNote,
  type FeynmanNoteCreateResponse,
  type FeynmanNotesResponse,
  type FeynmanReviewResponse,
} from '@accounting/contracts';
import { feynmanNoteFromRow, feynmanRepo } from '@accounting/db';
import { resolveRequestEnv, type AppDeps } from '../deps';
import { parseBody, parseWith } from '../http';
import { resolveFeynmanLlmConfig, reviewFeynmanWithLlm } from '../llm';
import type { AppEnv } from '../types';

/** 把库里的 review jsonb 校验为契约结构；非法/缺失 → null（不因历史脏数据 500）。 */
function normalizeStoredReview(raw: unknown): FeynmanReviewResponse | null {
  const parsed = FeynmanReviewResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function feynmanRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /**
   * POST /api/feynman/review：调上游 chat/completions 批改学生讲解（08 §4.2 / §5.3）。
   * 服务端转发请求头鉴权，不持久化；落库由客户端另行调用 POST /api/feynman/notes。
   */
  r.post('/feynman/review', async (c) => {
    const body = await parseBody(c, FeynmanReviewRequestSchema);
    // 鉴权由全局中间件负责（此处 c.get('userId') 已由路由层中间件校验，显式读取保证语义）。
    c.get('userId');
    const config = resolveFeynmanLlmConfig(resolveRequestEnv(deps, c.env), deps.llmTimeoutMs);
    const review = await reviewFeynmanWithLlm(config, body, deps.llmFetch ?? fetch);
    return c.json(review, 200);
  });

  /** GET /api/feynman/notes?kpId=&limit=20：我的费曼笔记（created_at desc）。 */
  r.get('/feynman/notes', async (c) => {
    const userId = c.get('userId');
    const q = parseWith(FeynmanNotesQuerySchema, c.req.query());
    const rows = await feynmanRepo.listFeynmanNotes(deps.db, {
      userId,
      kpId: q.kpId ?? null,
      limit: q.limit,
    });
    const items: FeynmanNote[] = rows.map((row) => {
      const note = feynmanNoteFromRow(row);
      const rawScore = note.score;
      // 历史脏数据（NaN/越界）归一并夹紧；非有限数视为 null。
      const score =
        rawScore === null || !Number.isFinite(rawScore)
          ? null
          : Math.max(0, Math.min(100, Math.round(rawScore)));
      return {
        id: note.id,
        kpId: note.kpId,
        text: note.text,
        score,
        review: normalizeStoredReview(note.review),
        createdAt: note.createdAt,
      };
    });
    const payload: FeynmanNotesResponse = { items };
    return c.json(payload, 200);
  });

  /** POST /api/feynman/notes：保存一条费曼笔记（201 {id}）。 */
  r.post('/feynman/notes', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, FeynmanNoteCreateRequestSchema);
    const createdAt = deps.clock().toISOString();
    const inserted = await feynmanRepo.insertFeynmanNote(deps.db, {
      userId,
      kpId: body.kpId,
      text: body.text,
      score: body.score ?? null,
      review: body.review ?? null,
      createdAt,
    });
    if (!inserted) throw new Error('feynman note insert returned no row');
    const payload: FeynmanNoteCreateResponse = { id: inserted.id };
    return c.json(payload, 201);
  });

  return r;
}
