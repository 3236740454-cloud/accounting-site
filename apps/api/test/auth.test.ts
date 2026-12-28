import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  ApiErrorSchema,
  MeResponseSchema,
  UserDTOSchema,
} from '@accounting/contracts';
import { createHarness, TEST_NOW } from './helpers';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../src/security';

describe('POST /api/auth/register', () => {
  it('201：返回 UserDTO（无 password_hash），Set-Cookie 带 HttpOnly/Secure/SameSite=Lax/30 天', async () => {
    const h = createHarness();
    const res = await h.request('/api/auth/register', {
      body: { email: 'Alice@Example.com', password: 'password123', displayName: ' 爱丽丝 ' },
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as any;
    const user = UserDTOSchema.parse(json.user);
    expect(user.email).toBe('alice@example.com');
    expect(user.displayName).toBe('爱丽丝');
    expect(user.settings).toEqual(DEFAULT_SETTINGS);
    expect(JSON.stringify(json)).not.toContain('password');

    const setCookies = res.headers.getSetCookie();
    expect(setCookies.length).toBe(1);
    const sc = setCookies[0];
    expect(sc).toMatch(/^sid=[0-9a-f]{64};/);
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('Secure');
    expect(sc).toContain('SameSite=Lax');
    expect(sc).toContain('Max-Age=2592000');
    expect(sc).toContain('Path=/');

    // 数据库侧：密码只存 pbkdf2 哈希；会话存 token 的 sha256 且 30 天后过期。
    const userRow = h.db.state.users[0];
    expect(String(userRow.password_hash)).toMatch(/^pbkdf2\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(String(userRow.password_hash)).not.toContain('password123');
    const token = /^sid=([0-9a-f]{64});/.exec(sc)![1];
    const session = h.db.state.sessions[0];
    expect(session.token_hash).toBe(await sha256Hex(token));
    expect(new Date(String(session.expires_at)).getTime()).toBe(TEST_NOW.getTime() + 30 * 24 * 3600 * 1000);
  });

  it('409 EMAIL_TAKEN：同邮箱（大小写不同）重复注册', async () => {
    const h = createHarness();
    const first = await h.register('dup@example.com');
    expect(first.res.status).toBe(201);
    const res = await h.request('/api/auth/register', {
      body: { email: 'DUP@example.com', password: 'password123', displayName: '另一个人' },
    });
    expect(res.status).toBe(409);
    const err = ApiErrorSchema.parse(await res.json());
    expect(err.error.code).toBe('EMAIL_TAKEN');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('400 VALIDATION：密码 <8 / 邮箱非法 / 缺 displayName', async () => {
    const h = createHarness();
    for (const body of [
      { email: 'a@example.com', password: 'short', displayName: 'x' },
      { email: 'not-an-email', password: 'password123', displayName: 'x' },
      { email: 'b@example.com', password: 'password123', displayName: '' },
      {},
    ]) {
      const res = await h.request('/api/auth/register', { body });
      expect(res.status).toBe(400);
      const err = ApiErrorSchema.parse(await res.json());
      expect(err.error.code).toBe('VALIDATION');
      expect(Array.isArray((err.error.details as any).issues)).toBe(true);
    }
    expect(h.db.state.users.length).toBe(0);
  });

  it('400 VALIDATION：空白 displayName 与非法 JSON', async () => {
    const h = createHarness();
    const blank = await h.request('/api/auth/register', {
      body: { email: 'c@example.com', password: 'password123', displayName: '   ' },
    });
    expect(blank.status).toBe(400);
    const badJson = await h.app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad',
    });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as any).error.code).toBe('VALIDATION');
  });
});

describe('POST /api/auth/login', () => {
  it('200：正确凭据返回 user 并下发新会话 cookie', async () => {
    const h = createHarness();
    const reg = await h.register('login@example.com', 'secret-pass');
    const res = await h.request('/api/auth/login', {
      body: { email: 'LOGIN@example.com', password: 'secret-pass' },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(UserDTOSchema.parse(json.user).email).toBe('login@example.com');
    const setCookie = res.headers.getSetCookie()[0];
    expect(setCookie).toMatch(/^sid=[0-9a-f]{64};/);
    expect(setCookie).not.toBe(reg.cookie.slice(4));
    expect(h.db.state.sessions.length).toBe(2);
  });

  it('401 BAD_CREDENTIALS：密码错误 / 邮箱不存在', async () => {
    const h = createHarness();
    await h.register('u@example.com', 'right-password');
    const wrong = await h.request('/api/auth/login', {
      body: { email: 'u@example.com', password: 'wrong-password' },
    });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as any).error.code).toBe('BAD_CREDENTIALS');
    const unknown = await h.request('/api/auth/login', {
      body: { email: 'ghost@example.com', password: 'whatever1' },
    });
    expect(unknown.status).toBe(401);
    expect(((await unknown.json()) as any).error.code).toBe('BAD_CREDENTIALS');
  });

  it('400 VALIDATION：缺密码 / 邮箱非法', async () => {
    const h = createHarness();
    const res = await h.request('/api/auth/login', { body: { email: 'u@example.com' } });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe('VALIDATION');
  });

  it('429 RATE_LIMITED：同一 IP 连续 10 次失败后锁定', async () => {
    const h = createHarness();
    await h.register('limit@example.com', 'right-password');
    const ip = { 'x-forwarded-for': '203.0.113.7' };
    for (let i = 0; i < 10; i += 1) {
      const res = await h.request('/api/auth/login', {
        body: { email: 'limit@example.com', password: 'wrong-password' },
        headers: ip,
      });
      expect(res.status).toBe(401);
    }
    // 第 11 次即使密码正确也被限速拦截。
    const blocked = await h.request('/api/auth/login', {
      body: { email: 'limit@example.com', password: 'right-password' },
      headers: ip,
    });
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as any).error.code).toBe('RATE_LIMITED');
    // 另一个 IP 不受影响。
    const other = await h.request('/api/auth/login', {
      body: { email: 'limit@example.com', password: 'right-password' },
      headers: { 'x-forwarded-for': '203.0.113.8' },
    });
    expect(other.status).toBe(200);
  });
});

describe('GET /api/me 与 POST /api/auth/logout', () => {
  it('200：带 sid 返回 {user, settings}', async () => {
    const h = createHarness();
    const { cookie, email } = await h.register('me@example.com', 'password123', '我');
    const res = await h.request('/api/me', { cookie });
    expect(res.status).toBe(200);
    const json = MeResponseSchema.parse(await res.json());
    expect(json.user.email).toBe(email);
    expect(json.user.displayName).toBe('我');
    expect(json.settings).toEqual(DEFAULT_SETTINGS);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('401 UNAUTHORIZED：无 cookie / 非法 cookie / 伪造 token', async () => {
    const h = createHarness();
    await h.register();
    for (const cookie of [undefined, 'sid=abc', `sid=${'0'.repeat(64)}`, 'other=1']) {
      const res = await h.request('/api/me', { cookie });
      expect(res.status).toBe(401);
      const err = ApiErrorSchema.parse(await res.json());
      expect(err.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('会话过期（30 天后）→ 401', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    h.setNow(new Date(TEST_NOW.getTime() + 31 * 24 * 3600 * 1000));
    const res = await h.request('/api/me', { cookie });
    expect(res.status).toBe(401);
  });

  it('logout 204 → 会话被撤销，旧 cookie 失效；无会话时 401', async () => {
    const h = createHarness();
    const { cookie } = await h.register();
    const out = await h.request('/api/auth/logout', { method: 'POST', cookie });
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie') ?? out.headers.getSetCookie().join(';')).toMatch(/sid=;/);
    const sessions = h.db.state.sessions;
    expect(sessions.length).toBe(1);
    expect(sessions[0].revoked_at).toBeTruthy();

    const after = await h.request('/api/me', { cookie });
    expect(after.status).toBe(401);

    const again = await h.request('/api/auth/logout', { method: 'POST', cookie });
    expect(again.status).toBe(401);
    expect(((await again.json()) as any).error.code).toBe('UNAUTHORIZED');
  });
});

describe('密码哈希（PBKDF2-SHA256）', () => {
  it('默认迭代次数 ≥ 100000，hash 格式 pbkdf2$<iter>$<salt>$<hash>，可校验', async () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(100_000);
    const stored = await hashPassword('correct horse battery staple');
    expect(stored).toMatch(/^pbkdf2\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    const parts = stored.split('$');
    expect(parts.length).toBe(4);
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(await verifyPassword('wrong password', stored)).toBe(false);
    // 随机盐：同一密码两次哈希不同。
    const another = await hashPassword('correct horse battery staple');
    expect(another).not.toBe(stored);
    // 非法格式不抛错，按不匹配处理。
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2$abc$!!!$!!!')).toBe(false);
  });
});
