import { Hono } from 'hono';
import { toDayKey } from '@accounting/core';
import {
  EmptyRequestSchema,
  HeartbeatRequestSchema,
  StudySessionEndRequestSchema,
  type HeartbeatResponse,
  type StudySessionStartResponse,
} from '@accounting/contracts';
import { studyRepo, toIsoRequired } from '@accounting/db';
import type { AppDeps } from '../deps';
import { notFound } from '../errors';
import { isUuid, parseBody } from '../http';
import type { AppEnv } from '../types';

/** 02 §3.2：服务端把 activeMsDelta clamp 到 [0, 60000]（单次心跳最多计 60s）。 */
const MAX_HEARTBEAT_DELTA_MS = 60_000;

export function clampHeartbeatDelta(value: number): number {
  return Math.min(MAX_HEARTBEAT_DELTA_MS, Math.max(0, Math.floor(value)));
}

export function studyRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  r.post('/study/session', async (c) => {
    const userId = c.get('userId');
    await parseBody(c, EmptyRequestSchema);
    const now = deps.clock();
    const dayKey = toDayKey(now);
    const row = await studyRepo.insertStudySession(deps.db, {
      userId,
      now: now.toISOString(),
      dayKey,
    });
    await studyRepo.addDailySession(deps.db, { userId, dayKey });
    const payload: StudySessionStartResponse = {
      sessionId: row.id,
      startedAt: toIsoRequired(row.started_at),
      dayKey,
    };
    return c.json(payload, 200);
  });

  r.post('/study/heartbeat', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, HeartbeatRequestSchema);
    const now = deps.clock();
    const nowIso = now.toISOString();
    const dayKey = toDayKey(now);
    if (!isUuid(body.sessionId)) throw notFound('学习会话不存在');

    if (!body.visible) {
      // 不可见（切走标签页/锁屏）只更新 last_seen_at，不计时长。
      const touched = await studyRepo.touchStudySession(deps.db, {
        sessionId: body.sessionId,
        userId,
        now: nowIso,
      });
      if (!touched) throw notFound('学习会话不存在');
      const payload: HeartbeatResponse = { ok: true, serverNow: nowIso, dayKey };
      return c.json(payload, 200);
    }

    const delta = clampHeartbeatDelta(body.activeMsDelta);
    const updated = await studyRepo.heartbeatStudySession(deps.db, {
      sessionId: body.sessionId,
      userId,
      delta,
      now: nowIso,
    });
    if (!updated) throw notFound('学习会话不存在');
    if (delta > 0) {
      // 单日 16h 上限由 study_time_daily 的 SQL（LEAST / LEAST）与 addDailyActive 保证。
      await studyRepo.addDailyActive(deps.db, { userId, dayKey, delta });
    }
    const payload: HeartbeatResponse = { ok: true, serverNow: nowIso, dayKey };
    return c.json(payload, 200);
  });

  r.post('/study/session/end', async (c) => {
    const userId = c.get('userId');
    const body = await parseBody(c, StudySessionEndRequestSchema);
    if (!isUuid(body.sessionId)) throw notFound('学习会话不存在');
    const now = deps.clock();
    const row = await studyRepo.endStudySession(deps.db, {
      sessionId: body.sessionId,
      userId,
      now: now.toISOString(),
      activeMs: body.activeMs,
    });
    if (!row) throw notFound('学习会话不存在');
    return c.json({ ok: true as const }, 200);
  });

  return r;
}
