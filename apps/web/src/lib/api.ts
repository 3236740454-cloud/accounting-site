import type {
  AuthResponse,
  HealthResponse,
  HeartbeatRequest,
  HeartbeatResponse,
  LoginRequest,
  MeResponse,
  MistakesResponse,
  OkResponse,
  PinCreateRequest,
  PinCreateResponse,
  PinsResponse,
  QuestionStatsResponse,
  QueueAddRequest,
  QueueAddResponse,
  QueueServeRequest,
  QueueSkipRequest,
  RecentSearchesResponse,
  RegisterRequest,
  ReviewRequest,
  ReviewResponse,
  SettingsDTO,
  SettingsPatch,
  StatsToday,
  StatsWeek,
  StudySessionEndRequest,
  StudySessionStartResponse,
  TodayDTO,
} from '@accounting/contracts';

/** 统一 API 客户端错误：携带 HTTP 状态、业务 code 与 details（对应契约 ApiError）。 */
export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** 可选中止信号：请求被中止时原样抛出 AbortError（React Query 取消语义）。 */
  signal?: AbortSignal;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  return (
    typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError'
  );
}

function abortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason;
  if (reason instanceof Error) return reason;
  return new DOMException('The operation was aborted.', 'AbortError');
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers, signal } = options;
  const hasBody = body !== undefined;

  if (signal?.aborted) throw abortError(signal);

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (isAbortError(err, signal)) throw abortError(signal);
    throw new ApiClientError(0, 'NETWORK', err instanceof Error ? err.message : 'network error');
  }

  if (res.status === 204) return undefined as T;

  const isJson = res.headers.get('content-type')?.includes('application/json') ?? false;
  let data: unknown = null;
  try {
    data = isJson ? await res.json() : await res.text();
  } catch (err) {
    if (isAbortError(err, signal)) throw abortError(signal);
    data = null;
  }

  if (!res.ok) {
    const errObj = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)
      ?.error;
    if (errObj && typeof errObj === 'object') {
      throw new ApiClientError(
        res.status,
        typeof errObj.code === 'string' ? errObj.code : 'HTTP_ERROR',
        typeof errObj.message === 'string' ? errObj.message : `request failed: ${res.status}`,
        errObj.details,
      );
    }
    const fallbackCode =
      res.status === 401
        ? 'UNAUTHORIZED'
        : res.status === 403
          ? 'FORBIDDEN'
          : res.status === 404
            ? 'NOT_FOUND'
            : res.status === 429
              ? 'RATE_LIMITED'
              : res.status >= 500
                ? 'INTERNAL'
                : 'HTTP_ERROR';
    throw new ApiClientError(res.status, fallbackCode, `request failed: ${res.status}`);
  }

  return data as T;
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });
const post = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: 'POST', body: body ?? {}, signal });
const patch = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: 'PATCH', body, signal });
const del = <T>(path: string, signal?: AbortSignal) =>
  request<T>(path, { method: 'DELETE', signal });

/** 02 API 契约的类型化客户端；所有方法对应 docs/02-数据与API契约.md。 */
export const api = {
  /* auth */
  register: (input: RegisterRequest) => post<AuthResponse>('/api/auth/register', input),
  login: (input: LoginRequest) => post<AuthResponse>('/api/auth/login', input),
  logout: () => post<void>('/api/auth/logout'),
  getMe: (signal?: AbortSignal) => get<MeResponse>('/api/me', signal),

  /* study session / 时长心跳 */
  startStudySession: () => post<StudySessionStartResponse>('/api/study/session'),
  heartbeat: (input: HeartbeatRequest) =>
    post<HeartbeatResponse>('/api/study/heartbeat', input),
  endStudySession: (input: StudySessionEndRequest) =>
    post<OkResponse>('/api/study/session/end', input),

  /* 今日队列 */
  getTodayQueue: (signal?: AbortSignal) => get<TodayDTO>('/api/queue/today', signal),
  addToQueue: (input: QueueAddRequest) => post<QueueAddResponse>('/api/queue/add', input),
  skipQueueItem: (input: QueueSkipRequest) => post<OkResponse>('/api/queue/skip', input),
  serveQueueItem: (input: QueueServeRequest) => post<OkResponse>('/api/queue/serve', input),

  /* 作答提交（FSRS） */
  submitReview: (input: ReviewRequest) => post<ReviewResponse>('/api/review', input),

  /* 统计 */
  getStatsToday: (signal?: AbortSignal) => get<StatsToday>('/api/stats/today', signal),
  getStatsWeek: (signal?: AbortSignal) => get<StatsWeek>('/api/stats/week', signal),
  getStatsQuestions: (limit = 100, signal?: AbortSignal) =>
    get<QuestionStatsResponse>(`/api/stats/questions?limit=${limit}`, signal),
  getMistakes: (limit = 30, signal?: AbortSignal) =>
    get<MistakesResponse>(`/api/mistakes?limit=${limit}`, signal),
  getRecentSearches: (limit = 10, signal?: AbortSignal) =>
    get<RecentSearchesResponse>(`/api/search/recent?limit=${limit}`, signal),
  logSearch: (query: string) => post<OkResponse>('/api/search/log', { query }),

  /* 设置 */
  getSettings: (signal?: AbortSignal) => get<SettingsDTO>('/api/settings', signal),
  patchSettings: (settings: SettingsPatch) => patch<SettingsDTO>('/api/settings', settings),

  /* 图钉 */
  getPins: (signal?: AbortSignal) => get<PinsResponse>('/api/pins', signal),
  createPin: (input: PinCreateRequest) => post<PinCreateResponse>('/api/pins', input),
  deletePin: (id: string) => del<void>(`/api/pins/${encodeURIComponent(id)}`),

  /* 健康检查 */
  health: (signal?: AbortSignal) => get<HealthResponse>('/api/health', signal),
};

export type ApiClient = typeof api;
