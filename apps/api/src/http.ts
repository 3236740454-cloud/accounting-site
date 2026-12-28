import type { Context } from 'hono';
import { validationError } from './errors';

/** zod schema 的最小结构约束（不直接 import zod，避免 apps/api 产生未声明的依赖）。 */
export interface ZodIssueLike {
  path: Array<string | number>;
  message: string;
  code?: string;
}

export interface SafeParser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: { issues: ZodIssueLike[] } };
}

export function parseWith<T>(schema: SafeParser<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationError({
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        ...(issue.code ? { code: issue.code } : {}),
      })),
    });
  }
  return result.data;
}

/** 读取 JSON 请求体：空 body 视为 `{}`；非法 JSON → 400 VALIDATION。 */
export async function readJson(c: Context): Promise<unknown> {
  const text = await c.req.text();
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw validationError(undefined, 'invalid JSON body');
  }
}

export async function parseBody<T>(c: Context, schema: SafeParser<T>): Promise<T> {
  const raw = await readJson(c);
  return parseWith(schema, raw);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 数据库 uuid 列的参数守卫：非 uuid 直接当作「不存在」，避免 Postgres 22P02 → 500。 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** 解析 `?limit=`：缺省取 def；非正整数 → 400；超过 max 时截到 max。 */
export function parseLimit(c: Context, def: number, max: number): number {
  const raw = c.req.query('limit');
  if (raw === undefined || raw === '') return def;
  if (!/^\d+$/.test(raw)) {
    throw validationError({ issues: [{ path: 'limit', message: 'limit must be a positive integer' }] });
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw validationError({ issues: [{ path: 'limit', message: 'limit must be a positive integer' }] });
  }
  return Math.min(value, max);
}
