import { Hono } from 'hono';
import {
  DEFAULT_SETTINGS,
  LoginRequestSchema,
  RegisterRequestSchema,
  type MeResponse,
  type UserDTO,
} from '@accounting/contracts';
import { sessionsRepo, usersRepo } from '@accounting/db';
import type { UserRow } from '@accounting/db';
import {
  clearSidCookie,
  parseSettings,
  readSession,
  startSession,
  userRowToDTO,
} from '../auth';
import type { AppDeps } from '../deps';
import { HttpError } from '../errors';
import { parseBody } from '../http';
import { clientIp, hashPassword, verifyPassword } from '../security';
import type { AppEnv } from '../types';

/** 唯一约束冲突（Postgres 23505）→ true；其它错误原样抛出。 */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  return (err as { code?: unknown }).code === '23505';
}

/** /api/auth/*：register / login / logout。 */
export function authRoutes(deps: AppDeps): Hono {
  const r = new Hono();

  r.post('/register', async (c) => {
    const body = await parseBody(c, RegisterRequestSchema);
    const now = deps.clock();
    const email = body.email.trim().toLowerCase();
    const displayName = body.displayName.trim();
    if (displayName.length === 0) {
      throw new HttpError(400, 'VALIDATION', 'displayName 不能为空', {
        issues: [{ path: 'displayName', message: 'displayName 不能为空' }],
      });
    }

    const existing = await usersRepo.findUserByEmail(deps.db, email);
    if (existing) throw new HttpError(409, 'EMAIL_TAKEN', '该邮箱已注册');

    const passwordHash = await hashPassword(body.password, deps.iterations);
    let row: UserRow;
    try {
      row = await usersRepo.insertUser(deps.db, {
        email,
        displayName,
        passwordHash,
        settings: DEFAULT_SETTINGS,
        now: now.toISOString(),
      });
    } catch (err) {
      // 并发注册同一邮箱：靠 users 邮箱唯一约束兜底，转成 409 EMAIL_TAKEN。
      if (isUniqueViolation(err)) throw new HttpError(409, 'EMAIL_TAKEN', '该邮箱已注册');
      throw err;
    }

    await startSession(deps, c, row.id, now);
    const user: UserDTO = userRowToDTO(row);
    return c.json({ user }, 201);
  });

  r.post('/login', async (c) => {
    const body = await parseBody(c, LoginRequestSchema);
    const ip = clientIp(c);
    if (deps.limiter.isBlocked(ip)) {
      throw new HttpError(429, 'RATE_LIMITED', '登录失败次数过多，请稍后再试');
    }
    const now = deps.clock();
    const email = body.email.trim().toLowerCase();
    const row = await usersRepo.findUserByEmail(deps.db, email);
    const ok = row ? await verifyPassword(body.password, row.password_hash) : false;
    if (!row || !ok) {
      deps.limiter.recordFailure(ip);
      throw new HttpError(401, 'BAD_CREDENTIALS', '邮箱或密码错误');
    }
    deps.limiter.reset(ip);
    await startSession(deps, c, row.id, now);
    const user: UserDTO = userRowToDTO(row);
    return c.json({ user }, 200);
  });

  r.post('/logout', async (c) => {
    const now = deps.clock();
    const session = await readSession(deps.db, c, now);
    if (!session) throw new HttpError(401, 'UNAUTHORIZED', '未登录或登录已失效');
    await sessionsRepo.revokeSession(deps.db, { tokenHash: session.tokenHash, now: now.toISOString() });
    clearSidCookie(c);
    return c.body(null, 204);
  });

  return r;
}

/** GET /api/me（需要 sid；挂在鉴权中间件之后）。 */
export function meRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();
  r.get('/me', async (c) => {
    const row = await usersRepo.findUserById(deps.db, c.get('userId'));
    if (!row) throw new HttpError(401, 'UNAUTHORIZED', '未登录或登录已失效');
    const user: UserDTO = userRowToDTO(row);
    const payload: MeResponse = { user, settings: parseSettings(row.settings) };
    return c.json(payload, 200);
  });
  return r;
}
