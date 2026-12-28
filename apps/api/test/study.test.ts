import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  HeartbeatResponseSchema,
  OkResponseSchema,
  StudySessionStartResponseSchema,
} from '@accounting/contracts';
import { MAX_DAILY_ACTIVE_MS } from '@accounting/db';
import { createHarness } from './helpers';

async function startSession(h: ReturnType<typeof createHarness>, cookie: string) {
  const res = await h.request('/api/study/session', { cookie, method: 'POST' });
  expect(res.status).toBe(200);
  return StudySessionStartResponseSchema.parse(await res.json());
}

describe('POST /api/study/session', () => {
  it('200：新建学习会话，返回 sessionId/startedAt/dayKey（Asia/Shanghai 日）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const res = await h.request('/api/study/session', { cookie, method: 'POST' });
    expect(res.status).toBe(200);
    const json = StudySessionStartResponseSchema.parse(await res.json());
    expect(json.dayKey).toBe('2026-12-28');
    expect(json.startedAt).toBe('2026-12-28T04:00:00.000Z');
    expect(json.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(h.db.state.study_sessions.length).toBe(1);
    expect(h.db.state.study_time_daily[0].sessions_count).toBe(1);
    expect(res.headers.get('cache-control')).toBeNull(); // POST 不强加 no-store
  });

  it('dayKey 用 Asia/Shanghai 而非 UTC：16:30Z（次日 00:30 CST）记到次日', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    h.setNow('2026-12-27T16:30:00.000Z');
    const json = await startSession(h, cookie);
    expect(json.dayKey).toBe('2026-12-28');
  });

  it('401：无 sid', async () => {
    const h = createHarness();
    const res = await h.request('/api/study/session', { method: 'POST' });
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/study/heartbeat', () => {
  it('200：visible=true 累加 activeMs；单次 delta clamp 到 60000', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const s = await startSession(h, cookie);

    const r1 = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 15000, visible: true },
    });
    expect(r1.status).toBe(200);
    const j1 = HeartbeatResponseSchema.parse(await r1.json());
    expect(j1.serverNow).toBe('2026-12-28T04:00:00.000Z');
    expect(j1.dayKey).toBe('2026-12-28');

    // 超过 60s 的 delta 被 clamp 到 60000。
    const r2 = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 999999, visible: true },
    });
    expect(r2.status).toBe(200);
    expect(h.db.state.study_time_daily[0].active_ms).toBe(75000);
    expect(h.db.state.study_sessions[0].active_ms).toBe(75000);
  });

  it('visible=false：只更新 last_seen_at，不计时长', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const s = await startSession(h, cookie);
    h.setNow('2026-12-28T04:00:30.000Z');
    const res = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 5000, visible: false },
    });
    expect(res.status).toBe(200);
    expect(h.db.state.study_time_daily[0].active_ms).toBe(0);
    expect(h.db.state.study_sessions[0].last_seen_at).toBe('2026-12-28T04:00:30.000Z');
  });

  it('400 VALIDATION：delta 负数 / 缺字段 / 非整数', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const s = await startSession(h, cookie);
    for (const body of [
      { sessionId: s.sessionId, activeMsDelta: -1, visible: true },
      { sessionId: s.sessionId, activeMsDelta: 1.5, visible: true },
      { sessionId: s.sessionId, activeMsDelta: 1000 },
      { activeMsDelta: 1000, visible: true },
    ]) {
      const res = await h.request('/api/study/heartbeat', { cookie, body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
  });

  it('404：sessionId 非 uuid / 不存在 / 属于其他用户（用户隔离）', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    const s = await startSession(h, a.cookie);

    const nonUuid = await h.request('/api/study/heartbeat', {
      cookie: a.cookie,
      body: { sessionId: 'not-a-uuid', activeMsDelta: 1000, visible: true },
    });
    expect(nonUuid.status).toBe(404);

    const missing = await h.request('/api/study/heartbeat', {
      cookie: a.cookie,
      body: { sessionId: '11111111-1111-4111-8111-111111111111', activeMsDelta: 1000, visible: true },
    });
    expect(missing.status).toBe(404);

    const other = await h.request('/api/study/heartbeat', {
      cookie: b.cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 1000, visible: true },
    });
    expect(other.status).toBe(404);
    expect(ApiErrorSchema.parse(await other.json()).error.code).toBe('NOT_FOUND');
    // A 的时长未被 B 的心跳污染。
    expect(h.db.state.study_time_daily.filter((d) => d.user_id === h.db.state.users[1].id).length).toBe(0);
  });

  it('单日 16h 上限：已达上限后再心跳不增长', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const s = await startSession(h, cookie);
    h.db.state.study_time_daily[0].active_ms = MAX_DAILY_ACTIVE_MS - 1000;
    const res = await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 60000, visible: true },
    });
    expect(res.status).toBe(200);
    expect(h.db.state.study_time_daily[0].active_ms).toBe(MAX_DAILY_ACTIVE_MS);
    await h.request('/api/study/heartbeat', {
      cookie,
      body: { sessionId: s.sessionId, activeMsDelta: 60000, visible: true },
    });
    expect(h.db.state.study_time_daily[0].active_ms).toBe(MAX_DAILY_ACTIVE_MS);
  });

  it('401：无 sid', async () => {
    const h = createHarness();
    const res = await h.request('/api/study/heartbeat', {
      body: { sessionId: 'x', activeMsDelta: 1, visible: true },
    });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/study/session/end', () => {
  it('200：结束会话（幂等：再次结束仍 200）；不存在的会话 404', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const s = await startSession(h, cookie);
    const res = await h.request('/api/study/session/end', {
      cookie,
      body: { sessionId: s.sessionId, activeMs: 45000 },
    });
    expect(res.status).toBe(200);
    expect(OkResponseSchema.parse(await res.json())).toEqual({ ok: true });
    expect(h.db.state.study_sessions[0].ended_at).toBe('2026-12-28T04:00:00.000Z');
    expect(h.db.state.study_sessions[0].active_ms).toBe(45000);

    const again = await h.request('/api/study/session/end', {
      cookie,
      body: { sessionId: s.sessionId, activeMs: 1000 },
    });
    expect(again.status).toBe(200);
  });

  it('404：非 uuid / 属于其他用户；400：缺 activeMs', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    const s = await startSession(h, a.cookie);
    const other = await h.request('/api/study/session/end', {
      cookie: b.cookie,
      body: { sessionId: s.sessionId, activeMs: 1 },
    });
    expect(other.status).toBe(404);
    const bad = await h.request('/api/study/session/end', {
      cookie: a.cookie,
      body: { sessionId: s.sessionId },
    });
    expect(bad.status).toBe(400);
    const nonUuid = await h.request('/api/study/session/end', {
      cookie: a.cookie,
      body: { sessionId: 'abc', activeMs: 1 },
    });
    expect(nonUuid.status).toBe(404);
    const unauth = await h.request('/api/study/session/end', {
      body: { sessionId: s.sessionId, activeMs: 1 },
    });
    expect(unauth.status).toBe(401);
  });
});
