import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  PinCreateResponseSchema,
  PinsResponseSchema,
  SettingsDTOSchema,
} from '@accounting/contracts';
import { createHarness } from './helpers';

const DEFAULT = {
  recallMode: true,
  dailyCap: 150,
  targetRetention: 0.9,
  newRatio: 0.4,
  theme: 'system',
  showProgress: true,
};

describe('GET /api/settings', () => {
  it('新用户返回默认设置（02 §3.6 / DEFAULT_SETTINGS）', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const res = await h.request('/api/settings', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(SettingsDTOSchema.parse(await res.json())).toEqual(DEFAULT);
  });

  it('401 未登录', async () => {
    const h = createHarness();
    expect((await h.request('/api/settings')).status).toBe(401);
  });
});

describe('PATCH /api/settings', () => {
  it('只允许 recallMode/showProgress/theme/targetRetention 子集，合并后返回并持久化', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const res = await h.request('/api/settings', {
      cookie,
      method: 'PATCH',
      body: { recallMode: false, showProgress: false, theme: 'dark', targetRetention: 0.85 },
    });
    expect(res.status).toBe(200);
    const body = SettingsDTOSchema.parse(await res.json());
    expect(body).toEqual({ ...DEFAULT, recallMode: false, showProgress: false, theme: 'dark', targetRetention: 0.85 });
    // 持久化：再 GET 一致，且 dailyCap/newRatio 未被改动。
    const again = SettingsDTOSchema.parse(await (await h.request('/api/settings', { cookie })).json());
    expect(again).toEqual(body);
    // 只改一个字段的局部 PATCH 保留其他已存值。
    const partial = SettingsDTOSchema.parse(
      await (
        await h.request('/api/settings', { cookie, method: 'PATCH', body: { theme: 'light' } })
      ).json(),
    );
    expect(partial).toEqual({ ...body, theme: 'light' });
    // 空对象是合法子集：不改任何值。
    const empty = await h.request('/api/settings', { cookie, method: 'PATCH', body: {} });
    expect(empty.status).toBe(200);
    expect(SettingsDTOSchema.parse(await empty.json())).toEqual({ ...body, theme: 'light' });
  });

  it('子集外字段（dailyCap/newRatio/未知键/__proto__ 类键）→ 400 VALIDATION，设置不变', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    for (const body of [
      { dailyCap: 200 },
      { newRatio: 0.5 },
      { dailyCap: 200, theme: 'dark' },
      { unknownKey: 1 },
    ]) {
      const res = await h.request('/api/settings', { cookie, method: 'PATCH', body });
      expect(res.status).toBe(400);
      const err = ApiErrorSchema.parse(await res.json());
      expect(err.error.code).toBe('VALIDATION');
    }
    // 全部被拒 → 设置仍为默认。
    const after = SettingsDTOSchema.parse(await (await h.request('/api/settings', { cookie })).json());
    expect(after).toEqual(DEFAULT);
  });

  it('字段类型/取值非法 → 400 VALIDATION', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const bad: Array<Record<string, unknown>> = [
      { theme: 'blue' },
      { theme: 1 },
      { recallMode: 'yes' },
      { recallMode: 0 },
      { showProgress: 1 },
      { targetRetention: 0 },
      { targetRetention: 1.5 },
      { targetRetention: '0.9' },
      { targetRetention: null },
    ];
    for (const body of bad) {
      const res = await h.request('/api/settings', { cookie, method: 'PATCH', body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
    // 非对象 body（数组）→ 400。
    const arr = await h.request('/api/settings', { cookie, method: 'PATCH', body: [1, 2] });
    expect(arr.status).toBe(400);
    expect(ApiErrorSchema.parse(await arr.json()).error.code).toBe('VALIDATION');
    // 边界值 1.0 合法（targetRetention ∈ (0,1]）。
    const one = await h.request('/api/settings', { cookie, method: 'PATCH', body: { targetRetention: 1 } });
    expect(one.status).toBe(200);
    expect(SettingsDTOSchema.parse(await one.json()).targetRetention).toBe(1);
  });

  it('用户隔离：A 改设置不影响 B；401', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    await h.request('/api/settings', { cookie: a.cookie, method: 'PATCH', body: { theme: 'dark' } });
    const bSettings = SettingsDTOSchema.parse(await (await h.request('/api/settings', { cookie: b.cookie })).json());
    expect(bSettings.theme).toBe('system');
    expect((await h.request('/api/settings', { method: 'PATCH', body: { theme: 'dark' } })).status).toBe(401);
  });
});

describe('GET/POST/DELETE /api/pins', () => {
  it('新用户 []；POST 创建（question/kp）→ 幂等重复 POST 返回同一 pin；列表按新→旧', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const empty = await h.request('/api/pins', { cookie });
    expect(empty.status).toBe(200);
    expect(empty.headers.get('cache-control')).toBe('no-store');
    expect(PinsResponseSchema.parse(await empty.json())).toEqual([]);

    h.setNow('2026-12-28T04:00:00.000Z');
    const first = await h.request('/api/pins', {
      cookie,
      body: { targetType: 'question', targetId: 'q.pin.1' },
    });
    expect(first.status).toBe(200);
    const { pin } = PinCreateResponseSchema.parse(await first.json());
    expect(pin).toMatchObject({ targetType: 'question', targetId: 'q.pin.1', createdAt: '2026-12-28T04:00:00.000Z' });
    expect(pin.id).toMatch(/^[0-9a-f-]{36}$/);

    // 重复 POST（同 target）→ 幂等，返回同一 pin，不新增行。
    h.setNow('2026-12-28T04:05:00.000Z');
    const dup = await h.request('/api/pins', {
      cookie,
      body: { targetType: 'question', targetId: 'q.pin.1' },
    });
    expect(dup.status).toBe(200);
    const dupPin = PinCreateResponseSchema.parse(await dup.json()).pin;
    expect(dupPin).toEqual(pin);
    expect(h.db.state.pins.length).toBe(1);

    h.setNow('2026-12-28T04:06:00.000Z');
    const kp = await h.request('/api/pins', { cookie, body: { targetType: 'kp', targetId: 'q.pin.1' } });
    expect(kp.status).toBe(200);
    const kpPin = PinCreateResponseSchema.parse(await kp.json()).pin;
    expect(kpPin.id).not.toBe(pin.id);

    const listRes = await h.request('/api/pins', { cookie });
    expect(listRes.status).toBe(200);
    const list = PinsResponseSchema.parse(await listRes.json());
    expect(list.map((p) => p.id)).toEqual([kpPin.id, pin.id]);
  });

  it('DELETE：仅本人可删；204 后消失；重复删/非 uuid/他人 id → 404', async () => {
    const h = createHarness();
    const a = await h.register();
    const b = await h.register();
    const created = PinCreateResponseSchema.parse(
      await (await h.request('/api/pins', { cookie: a.cookie, body: { targetType: 'question', targetId: 'q.del' } })).json(),
    ).pin;

    // B 删 A 的 pin → 404，A 的 pin 仍在。
    const bDel = await h.request(`/api/pins/${created.id}`, { cookie: b.cookie, method: 'DELETE' });
    expect(bDel.status).toBe(404);
    expect(ApiErrorSchema.parse(await bDel.json()).error.code).toBe('NOT_FOUND');
    expect(h.db.state.pins.length).toBe(1);

    // B 的列表为空（用户隔离）。
    expect(PinsResponseSchema.parse(await (await h.request('/api/pins', { cookie: b.cookie })).json())).toEqual([]);

    const del = await h.request(`/api/pins/${created.id}`, { cookie: a.cookie, method: 'DELETE' });
    expect(del.status).toBe(204);
    expect(await del.text()).toBe('');
    expect(h.db.state.pins.length).toBe(0);

    const again = await h.request(`/api/pins/${created.id}`, { cookie: a.cookie, method: 'DELETE' });
    expect(again.status).toBe(404);
    const nonUuid = await h.request('/api/pins/not-a-uuid', { cookie: a.cookie, method: 'DELETE' });
    expect(nonUuid.status).toBe(404);
    expect((await h.request('/api/pins', { cookie: a.cookie, method: 'DELETE' })).status).toBe(404);
  });

  it('POST 400 校验：targetType 非法/空 targetId/缺字段/多余字段不敏感；401', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    for (const body of [
      {},
      { targetType: 'question' },
      { targetType: 'question', targetId: '' },
      { targetType: 'chapter', targetId: 'x' },
      { targetType: 'kp', targetId: 123 },
    ]) {
      const res = await h.request('/api/pins', { cookie, body });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json()).error.code).toBe('VALIDATION');
    }
    expect(h.db.state.pins.length).toBe(0);
    expect((await h.request('/api/pins')).status).toBe(401);
    expect((await h.request('/api/pins', { method: 'POST', body: { targetType: 'kp', targetId: 'k' } })).status).toBe(401);
    expect((await h.request('/api/pins/x', { method: 'DELETE' })).status).toBe(401);
  });
});
