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
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers } = options;
  const hasBody = body !== undefined;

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
    });
  } catch (err) {
    throw new ApiClientError(0, 'NETWORK', err instanceof Error ? err.message : 'network error');
  }

  if (res.status === 204) return undefined as T;

  const isJson = res.headers.get('content-type')?.includes('application/json') ?? false;
  let data: unknown = null;
  try {
    data = isJson ? await res.json() : await res.text();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)
      ?.error;
    throw new ApiClientError(
      res.status,
      errObj?.code ?? 'HTTP_ERROR',
      errObj?.message ?? `request failed: ${res.status}`,
      errObj?.details,
    );
  }

  return data as T;
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body ?? {} });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

/** 02 API 契约的类型化客户端；所有方法对应 docs/02-数据与API契约.md。 */
export const api = {
  /* auth */
  register: (input: RegisterRequest) => post<AuthResponse>('/api/auth/register', input),
  login: (input: LoginRequest) => post<AuthResponse>('/api/auth/login', input),
  logout: () => post<void>('/api/auth/logout'),
  getMe: () => get<MeResponse>('/api/me'),

  /* study session / 时长心跳 */
  startStudySession: () => post<StudySessionStartResponse>('/api/study/session'),
  heartbeat: (input: HeartbeatRequest) =>
    post<HeartbeatResponse>('/api/study/heartbeat', input),
  endStudySession: (input: StudySessionEndRequest) =>
    post<OkResponse>('/api/study/session/end', input),

  /* 今日队列 */
  getTodayQueue: () => get<TodayDTO>('/api/queue/today'),
  addToQueue: (input: QueueAddRequest) => post<QueueAddResponse>('/api/queue/add', input),
  skipQueueItem: (input: QueueSkipRequest) => post<OkResponse>('/api/queue/skip', input),
  serveQueueItem: (input: QueueServeRequest) => post<OkResponse>('/api/queue/serve', input),

  /* 作答提交（FSRS） */
  submitReview: (input: ReviewRequest) => post<ReviewResponse>('/api/review', input),

  /* 统计 */
  getStatsToday: () => get<StatsToday>('/api/stats/today'),
  getStatsWeek: () => get<StatsWeek>('/api/stats/week'),
  getStatsQuestions: (limit = 100) =>
    get<QuestionStatsResponse>(`/api/stats/questions?limit=${limit}`),
  getMistakes: (limit = 30) => get<MistakesResponse>(`/api/mistakes?limit=${limit}`),
  getRecentSearches: (limit = 10) =>
    get<RecentSearchesResponse>(`/api/search/recent?limit=${limit}`),
  logSearch: (query: string) => post<OkResponse>('/api/search/log', { query }),

  /* 设置 */
  getSettings: () => get<SettingsDTO>('/api/settings'),
  patchSettings: (settings: SettingsPatch) => patch<SettingsDTO>('/api/settings', settings),

  /* 图钉 */
  getPins: () => get<PinsResponse>('/api/pins'),
  createPin: (input: PinCreateRequest) => post<PinCreateResponse>('/api/pins', input),
  deletePin: (id: string) => del<void>(`/api/pins/${encodeURIComponent(id)}`),

  /* 健康检查 */
  health: () => get<HealthResponse>('/api/health'),
};

export type ApiClient = typeof api;
