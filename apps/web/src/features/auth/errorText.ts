import { ApiClientError } from '../../lib/api';

/** ErrorCode → 中文文案（02 §1 统一错误体；未知 code 回退服务端 message）。 */
const ERROR_MESSAGES: Record<string, string> = {
  VALIDATION: '请检查填写内容是否符合要求',
  UNAUTHORIZED: '登录已过期，请重新登录',
  BAD_CREDENTIALS: '邮箱或密码不正确',
  FORBIDDEN: '没有权限执行该操作',
  NOT_FOUND: '内容不存在或已下线',
  EMAIL_TAKEN: '该邮箱已注册，请直接登录',
  CONFLICT: '操作冲突，请稍后重试',
  UNPROCESSABLE: '提交的数据无法处理',
  RATE_LIMITED: '操作过于频繁，请稍后再试',
  INTERNAL: '服务器开小差了，请稍后再试',
  NETWORK: '网络连接失败，请检查网络后重试',
};

export function describeApiError(err: unknown, fallback = '操作失败，请稍后重试'): string {
  if (err instanceof ApiClientError) {
    const mapped = ERROR_MESSAGES[err.code];
    if (mapped) return mapped;
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** 登录后跳转目标：仅接受站内绝对路径，防止开放重定向。 */
export function safeNext(raw: string | null | undefined, fallback = '/'): string {
  if (!raw) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  if (raw.startsWith('/login') || raw.startsWith('/register')) return fallback;
  return raw;
}
