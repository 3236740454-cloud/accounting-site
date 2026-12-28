import type { Context } from 'hono';

/**
 * 密码与会话安全原语（02 §3.1）：
 * - PBKDF2-SHA256（Web Crypto，Workers/Node 通用），存储格式 `pbkdf2$<iterations>$<salt_b64>$<hash_b64>`；
 * - 会话 token：32 字节随机 hex（进 HttpOnly cookie），DB 只存 sha256(token) hex；
 * - 登录失败限速：内存计数（≥10 次 / 15 分钟 / IP → 429）。
 */

const encoder = new TextEncoder();

export const DEFAULT_PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const HASH_BYTES = 32;
export const SID_COOKIE = 'sid';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function deriveBits(password: string, salt: Uint8Array, iterations: number, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

/** 生成 `pbkdf2$<iter>$<salt>$<hash>`。iterations 必须 ≥ 100000（测试可显式降低以加速）。 */
export async function hashPassword(password: string, iterations: number = DEFAULT_PBKDF2_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await deriveBits(password, salt, iterations, HASH_BYTES);
  return `pbkdf2$${iterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64(parts[2]);
    expected = fromBase64(parts[3]);
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = await deriveBits(password, salt, iterations, expected.length);
  return constantTimeEqual(actual, expected);
}

/** sha256(text) → 64 位小写 hex。 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return toHex(new Uint8Array(digest));
}

/** 32 字节随机 token（hex，64 字符）：只把原文放 cookie，DB 存 sha256。 */
export function randomToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

/* ------------------------------- 登录失败限速 ------------------------------- */

export interface LoginRateLimiter {
  isBlocked(ip: string): boolean;
  recordFailure(ip: string): void;
  reset(ip: string): void;
}

export function createLoginRateLimiter(opts: {
  maxFailures: number;
  windowMs: number;
  nowMs?: () => number;
}): LoginRateLimiter {
  const nowMs = opts.nowMs ?? (() => Date.now());
  const entries = new Map<string, { count: number; windowStart: number }>();

  function prune(t: number): void {
    if (entries.size <= 5000) return;
    for (const [key, entry] of entries) {
      if (t - entry.windowStart >= opts.windowMs) entries.delete(key);
    }
  }

  return {
    isBlocked(ip) {
      const entry = entries.get(ip);
      if (!entry) return false;
      if (nowMs() - entry.windowStart >= opts.windowMs) {
        entries.delete(ip);
        return false;
      }
      return entry.count >= opts.maxFailures;
    },
    recordFailure(ip) {
      const t = nowMs();
      prune(t);
      const entry = entries.get(ip);
      if (!entry || t - entry.windowStart >= opts.windowMs) entries.set(ip, { count: 1, windowStart: t });
      else entry.count += 1;
    },
    reset(ip) {
      entries.delete(ip);
    },
  };
}

export function clientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return c.req.header('x-real-ip') ?? 'unknown';
}
