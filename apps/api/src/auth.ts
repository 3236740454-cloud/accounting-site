import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { mergeSettings, type SettingsDTO, type UserDTO } from '@accounting/contracts';
import { sessionsRepo, toIsoRequired } from '@accounting/db';
import type { SqlExecutor, UserRow } from '@accounting/db';
import type { AppDeps } from './deps';
import { HttpError } from './errors';
import { SESSION_TTL_SECONDS, SID_COOKIE, randomToken, sha256Hex } from './security';
import type { AppEnv } from './types';

/** settings 列（jsonb 对象或 JSON 字符串）→ 合法 SettingsDTO（缺省字段回退默认值）。 */
export function parseSettings(raw: unknown): SettingsDTO {
  if (typeof raw === 'string') {
    try {
      return mergeSettings(JSON.parse(raw));
    } catch {
      return mergeSettings(null);
    }
  }
  return mergeSettings(raw);
}

/** users 行 → UserDTO（绝不包含 password_hash / token）。 */
export function userRowToDTO(row: UserRow): UserDTO {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: toIsoRequired(row.created_at),
    settings: parseSettings(row.settings),
  };
}

/**
 * 公开路径（不要求 sid）：
 * - /api/auth/*：register / login 无会话可用；logout 在 handler 内自行校验会话；
 * - /api/health：健康检查；
 * - /api/internal/*：cron 端点用 Bearer CRON_SECRET 鉴权。
 */
export function isPublicApiPath(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (path === '/api/health' && (verb === 'GET' || verb === 'HEAD')) return true;
  if (path.startsWith('/api/auth/')) return true;
  if (path.startsWith('/api/internal/')) return true;
  return false;
}

/** sid cookie 的 SameSite：默认 Lax（同源部署）；跨站前端（COOKIE_SAMESITE=None）时放开。 */
function sidSameSite(c: Context): 'Lax' | 'None' | 'Strict' {
  const fromCtx = (c.env as { COOKIE_SAMESITE?: unknown } | undefined)?.COOKIE_SAMESITE;
  const fromProcess =
    typeof process !== 'undefined' && process.env ? process.env.COOKIE_SAMESITE : undefined;
  const raw = fromCtx ?? fromProcess;
  return raw === 'None' || raw === 'Strict' ? raw : 'Lax';
}

export function setSidCookie(c: Context, token: string): void {
  setCookie(c, SID_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: sidSameSite(c),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSidCookie(c: Context): void {
  deleteCookie(c, SID_COOKIE, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: sidSameSite(c),
  });
}

/** 新建会话并把 sid token 写入 cookie（DB 只存 sha256(token)）。 */
export async function startSession(deps: AppDeps, c: Context, userId: string, now: Date): Promise<void> {
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  await sessionsRepo.insertSession(deps.db, {
    userId,
    tokenHash,
    expiresAt,
    now: now.toISOString(),
  });
  setSidCookie(c, token);
}

/** 读取 sid cookie 并解析有效会话；无会话/已撤销/已过期返回 null。 */
export async function readSession(
  db: SqlExecutor,
  c: Context,
  now: Date,
): Promise<{ userId: string; tokenHash: string } | null> {
  const token = getCookie(c, SID_COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await sessionsRepo.resolveSession(db, { tokenHash, now: now.toISOString() });
  if (!row) return null;
  return { userId: row.user_id, tokenHash };
}

/** 鉴权中间件：校验 sid cookie → 注入 userId / tokenHash；失败抛 401 UNAUTHORIZED。 */
export function authMiddleware(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const session = await readSession(deps.db, c, deps.clock());
    if (!session) throw new HttpError(401, 'UNAUTHORIZED', '未登录或登录已失效');
    c.set('userId', session.userId);
    c.set('tokenHash', session.tokenHash);
    await next();
  };
}
