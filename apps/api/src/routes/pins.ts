import { Hono } from 'hono';
import { PinCreateRequestSchema, type Pin, type PinCreateResponse } from '@accounting/contracts';
import { pinFromRow, pinsRepo } from '@accounting/db';
import type { AppDeps } from '../deps';
import { notFound } from '../errors';
import { isUuid, parseBody } from '../http';
import type { AppEnv } from '../types';

export function pinsRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  /** GET /api/pins：当前用户的图钉列表。 */
  r.get('/pins', async (c) => {
    const userId = c.get('userId');
    const rows = await pinsRepo.listPins(deps.db, userId);
    const list: Pin[] = rows.map((row) => pinFromRow(row));
    return c.json(list, 200);
  });

  /** POST /api/pins：幂等——同一 (userId, targetType, targetId) 已存在则返回已有 pin。 */
  r.post('/pins', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, PinCreateRequestSchema);
    const existing = await pinsRepo.findPinByTarget(deps.db, {
      userId,
      targetType: body.targetType,
      targetId: body.targetId,
    });
    if (existing) {
      const payload: PinCreateResponse = { pin: pinFromRow(existing) };
      return c.json(payload, 200);
    }
    const inserted = await pinsRepo.insertPin(deps.db, {
      userId,
      targetType: body.targetType,
      targetId: body.targetId,
      now: deps.clock().toISOString(),
    });
    // ON CONFLICT DO NOTHING 返回空时（并发下已被插入）重读已有行。
    const row =
      inserted ??
      (await pinsRepo.findPinByTarget(deps.db, {
        userId,
        targetType: body.targetType,
        targetId: body.targetId,
      }));
    if (!row) throw new Error('pin insert failed: row disappeared');
    const payload: PinCreateResponse = { pin: pinFromRow(row) };
    return c.json(payload, 200);
  });

  /** DELETE /api/pins/:id：仅能删自己的图钉；不存在 / 非本人 → 404。 */
  r.delete('/pins/:id', async (c) => {
    const userId = c.get('userId');
    const pinId = c.req.param('id');
    if (!isUuid(pinId)) throw notFound('图钉不存在');
    const deleted = await pinsRepo.deletePin(deps.db, { userId, pinId });
    if (!deleted) throw notFound('图钉不存在');
    return c.body(null, 204);
  });

  return r;
}
