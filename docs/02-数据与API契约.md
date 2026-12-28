# 02 · 数据与 API 契约

> 版本 v1.0 · 2026-12-28 · 状态：冻结
> 所有类型集中定义在 `packages/contracts/src/**`（zod schema + TS type 推导）。本文件的 SQL 与 DTO 是契约正文。

约定：
- 主键 `id uuid default gen_random_uuid()`；表名/列名 snake_case；JSON 字段用 snake_case 定键名，API 出参用 camelCase（由 `packages/contracts` 的 mapper 转换）。
- 所有时间列为 `timestamptz`；`day_key` 列为 `date`（Asia/Shanghai 口径，由 `packages/core/day.ts` 的 `toDayKey` 产生）。
- 所有涉及用户的查询必须带 `user_id`（I-12）。
- 「仅追加」表：`review_logs`、`feed_events`。

---

## 1. 数据库表（Postgres 15+）

### 1.1 `users`

```sql
create table users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  display_name  text not null,
  password_hash text not null,          -- 格式：pbkdf2$<iterations>$<salt_b64>$<hash_b64>
  settings      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index users_email_lower_uq on users (lower(email));
```

`settings` 形状（缺省值由 `DEFAULT_SETTINGS` 合并，前端/服务端都走同一个 `mergeSettings()`）：

```jsonc
{
  "recallMode": true,        // 回忆模式：保护 pending，不淘汰（默认开，见 03 §4）
  "dailyCap": 150,           // 固定 150；v1 不开放修改（保留字段）
  "targetRetention": 0.9,    // FSRS 目标保留率
  "newRatio": 0.4,           // 新题预算占比（40%）
  "theme": "system",         // "light" | "dark" | "system"
  "showProgress": true       // 顶部进度小圆环显示开关
}
```

### 1.2 `sessions`

```sql
create table sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null,                    -- sha256(token) hex；cookie 里是原始 token
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create unique index sessions_token_hash_uq on sessions (token_hash);
create index sessions_user_idx on sessions (user_id);
```

- cookie 名 `sid`；`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`（30 天）。
- 登出 = 写 `revoked_at`。

### 1.3 `study_sessions`

```sql
create table study_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at     timestamptz,
  active_ms    bigint not null default 0,
  day_key      date not null                    -- 创建时按 Asia/Shanghai 记
);
create index study_sessions_user_day_idx on study_sessions (user_id, day_key);
```

### 1.4 `study_time_daily`

```sql
create table study_time_daily (
  user_id           uuid not null references users(id) on delete cascade,
  day_key           date not null,
  active_ms         bigint not null default 0,   -- 学习时长（页面可见 + 有交互）
  question_ms       bigint not null default 0,   -- 做题用时合计
  questions_answered int not null default 0,
  questions_correct  int not null default 0,
  sessions_count    int not null default 0,
  primary key (user_id, day_key)
);
```

### 1.5 `question_state`（FSRS 卡片状态，每用户每题一行）

```sql
create table question_state (
  user_id         uuid not null references users(id) on delete cascade,
  question_id     text not null,
  state           smallint not null default 0,   -- 0 new, 1 learning, 2 review, 3 relearning
  stability       real not null default 0,
  difficulty      real not null default 0,
  reps            int not null default 0,
  lapses          int not null default 0,
  last_review_at  timestamptz,
  next_due_at     timestamptz,                   -- null = 新题未学
  elapsed_days    int not null default 0,
  scheduled_days  int not null default 0,
  last_rating     smallint,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (user_id, question_id)
);
create index question_state_due_idx on question_state (user_id, next_due_at);
```

### 1.6 `review_logs`（仅追加）

```sql
create table review_logs (
  id              bigserial primary key,
  user_id         uuid not null references users(id) on delete cascade,
  question_id     text not null,
  queue_item_id   uuid,
  rating          smallint not null check (rating between 1 and 4),
  correct         boolean not null,
  elapsed_ms      int not null check (elapsed_ms >= 0),
  day_key         date not null,
  reviewed_at     timestamptz not null default now(),
  idempotency_key text not null,
  state_before    jsonb,        -- CardState 快照（可选，调试/回放用）
  state_after     jsonb,        -- CardState 快照
  result          jsonb         -- 首次响应的快照，用于重放（见 I-03）
);
create unique index review_logs_idem_uq on review_logs (idempotency_key);
create index review_logs_user_day_idx on review_logs (user_id, day_key);
create index review_logs_user_q_idx on review_logs (user_id, question_id, reviewed_at desc);
```

### 1.7 `daily_queue_items`（每日题库条目）

```sql
create table daily_queue_items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  question_id   text not null,
  day_key       date not null,                    -- 生成日（跨日保留时不变）
  origin        text not null check (origin in ('review','new','pin','search','mistake')),
  status        text not null default 'pending' check (status in ('pending','done','skipped','evicted')),
  position      int not null default 0,           -- 生成序（非展示序；展示序由推流给）
  created_at    timestamptz not null default now(),
  done_at       timestamptz,
  skipped_at    timestamptz,
  evicted_at    timestamptz
);
-- 同一用户同一题，任意时刻至多一条 pending（I-02）
create unique index dqi_pending_uq on daily_queue_items (user_id, question_id) where status = 'pending';
create index dqi_user_status_day_idx on daily_queue_items (user_id, status, day_key);
```

### 1.8 `search_logs`

```sql
create table search_logs (
  id         bigserial primary key,
  user_id    uuid not null references users(id) on delete cascade,
  query      text not null,
  normalized text not null,                 -- 去空格小写；用于「近日重复搜索」
  day_key    date not null,
  created_at timestamptz not null default now()
);
create index search_logs_user_created_idx on search_logs (user_id, created_at desc);
```

### 1.9 `pins`

```sql
create table pins (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('question','kp')),
  target_id   text not null,
  created_at  timestamptz not null default now()
);
create unique index pins_uq on pins (user_id, target_type, target_id);
```

### 1.10 `feed_events`（推流护栏指标）

```sql
create table feed_events (
  id            bigserial primary key,
  user_id       uuid not null references users(id) on delete cascade,
  question_id   text not null,
  queue_item_id uuid,
  event_type    text not null check (event_type in ('impression','dwell','submit','skip','wave_end')),
  dwell_ms      int,
  day_key       date not null,
  created_at    timestamptz not null default now()
);
create index feed_events_user_day_idx on feed_events (user_id, day_key);
```

### 1.11 `user_systems`（综合素质 · 学习体系搭建，P2 可选）

```sql
create table user_systems (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  data       jsonb not null default '{}'::jsonb,  -- { nodes:[{kpId, parentId, note}], order:[] }
  updated_at timestamptz not null default now()
);
```

---

## 2. DTO 类型（`packages/contracts/src`）

```ts
export type Rating = 1 | 2 | 3 | 4;
export type QueueOrigin = 'review' | 'new' | 'pin' | 'search' | 'mistake';
export type QueueStatus = 'pending' | 'done' | 'skipped' | 'evicted';

export interface CardStateDTO {
  state: 0 | 1 | 2 | 3;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  nextDueAt: string | null;      // ISO8601
  lastReviewAt: string | null;
}

export interface QueueItemDTO {
  queueItemId: string;
  questionId: string;
  origin: QueueOrigin;
  dayKey: string;                // 生成日
  status: QueueStatus;
  state: CardStateDTO | null;    // 无状态 = 新题
}

export interface TodayDTO {
  dayKey: string;
  cap: number;                   // 150
  answeredToday: number;         // 今日已答（review_logs count by day_key）
  pendingCount: number;          // pending 条目数（含跨日）
  serverNow: string;             // ISO8601 +08:00
  items: QueueItemDTO[];         // 未完成 + 今日已完成（前端分开展示）
}
```

`packages/contracts` 必导出：`Rating`、`QueueOrigin`、`QueueStatus`、`CardStateDTO`、`QueueItemDTO`、`TodayDTO`、`SettingsDTO`、`UserDTO`、`QuestionDTO`（见 04）、`KnowledgePointDTO`（见 04）、`ConfidenceDTO`、`ApiError`、以及所有 zod schema（`UserDTOSchema` 等）。

---

## 3. API 契约（前缀 `/api`，JSON，cookie 会话）

通用：
- 请求体/响应体 snake_case ？**否**：一律 camelCase（前端 DTO）。
- 错误响应：`{ "error": { "code": "UNAUTHORIZED", "message": "…" } }`，HTTP 状态见下表。
- 所有 `GET` 带 `Cache-Control: no-store`；内容静态文件除外。
- 认证：除 `/api/auth/*`、`/api/internal/*`、`GET /api/health` 外，全部要求有效 `sid` cookie。

### 3.1 认证

| 方法 | 路径 | 请求 | 响应 | 错误 |
|---|---|---|---|---|
| POST | `/api/auth/register` | `{email, password, displayName}` | 201 `{user: UserDTO}` + Set-Cookie | 400 VALIDATION / 409 EMAIL_TAKEN |
| POST | `/api/auth/login` | `{email, password}` | 200 `{user}` + Set-Cookie | 401 BAD_CREDENTIALS / 429 RATE_LIMITED |
| POST | `/api/auth/logout` | — | 204（清 cookie，撤销 session） | 401 |
| GET | `/api/me` | — | 200 `{user: UserDTO, settings: SettingsDTO}` | 401 |

- `UserDTO = { id, email, displayName, createdAt, settings }`；**绝不返回** password_hash / token。
- 密码规则：≥ 8 字符；PBKDF2-SHA256 ≥ 100,000 迭代，每用户随机 salt（16B）。
- 登录失败 ≥ 10 次/15 分钟/IP → 429（内存或 DB 计数皆可，v1 实现简单限速即可）。

### 3.2 学习会话（时长记录）

| 方法 | 路径 | 请求 | 响应 |
|---|---|---|---|
| POST | `/api/study/session` | `{}` | 200 `{sessionId, startedAt, dayKey}` |
| POST | `/api/study/heartbeat` | `{sessionId, activeMsDelta, visible}` | 200 `{ok: true, serverNow, dayKey}` |
| POST | `/api/study/session/end` | `{sessionId, activeMs}` | 200 `{ok: true}` |

- 客户端每 30s 发一次 heartbeat；服务端 clamp `activeMsDelta` 到 `[0, 60000]`，并写 `study_sessions.active_ms`、`last_seen_at`；同时 upsert `study_time_daily.active_ms`（按服务端 dayKey）。
- `visible=false` 的 heartbeat 只更新 `last_seen_at`，不加时长。

### 3.3 每日题库

| 方法 | 路径 | 请求 | 响应 |
|---|---|---|---|
| GET | `/api/queue/today` | —（隐式 ensure） | 200 `TodayDTO` |
| POST | `/api/queue/add` | `{questionId, origin: 'pin'\|'search'\|'mistake'}` | 200 `{item: QueueItemDTO}`（幂等：已 pending 则返回已有） |
| POST | `/api/queue/skip` | `{queueItemId}` | 200 `{ok: true}` |
| POST | `/api/queue/serve` | `{queueItemId, servedAt?}` | 200 `{ok: true}`（记录 `servedAt` 供计时用；存 `feed_events` impression） |

- `GET /api/queue/today`：先 ensure（见 03 §4，幂等），再返回。
- `answeredToday` = `count(review_logs where user_id=? and day_key=?)`。
- `items` 的排序：确定性回退顺序（`created_at asc`）；展示顺序由前端用 `packages/core` 的 `rankQueue()` 计算（见 03 §5，理由：内容元数据在前端）。
- `queue/add` 不占 150 预算（I-06），但同一题仍受「至多一条 pending」约束。

### 3.4 答题提交

`POST /api/review`

```jsonc
// 请求
{
  "questionId": "q.accounting.202612.0001",
  "queueItemId": "uuid|null",
  "rating": 3,
  "correct": true,
  "elapsedMs": 41200,
  "idempotencyKey": "uuid-v4"      // 客户端生成；同一次提交重试时不变
}
// 200 响应
{
  "ok": true,
  "replayed": false,               // 幂等重放时 true
  "state": { /* CardStateDTO */ },
  "nextDueAt": "2027-01-03T09:00:00.000Z",
  "today": { "dayKey": "2026-12-28", "answered": 24, "cap": 150 }
}
```

规则：
- `rating` 由客户端用 `ratingFromAnswer()` 推导（03 §3）；服务端按契约接收并做范围校验（1..4）。
- 服务端在一次事务里执行 I-04 的顺序；`elapsedMs` clamp 到 `[300, 600000]`。
- 重复 `idempotencyKey`：返回 `review_logs.result` 快照（`replayed: true`），不重复写。
- `queueItemId` 为空：只更新 FSRS，不动队列。
- 错题即 `rating == 1`；「重复做错」由 `review_logs` 聚合（同一题 `rating=1` 次数 ≥ 2）。

### 3.5 统计 / 右侧面板

| 方法 | 路径 | 响应 |
|---|---|---|
| GET | `/api/stats/today` | `{dayKey, activeMs, questionMs, answered, correct, cap, streakDays}` |
| GET | `/api/stats/week` | `{fromDayKey, toDayKey, days:[{dayKey, activeMs, answered, correct}], totals:{...}}` |
| GET | `/api/stats/questions?limit=100` | `[{questionId, attempts, wrong, errorRate, lastWrongAt}]`（供前端映射「易错点」：按 KP 聚合） |
| GET | `/api/mistakes?limit=30` | `[{questionId, wrongCount, lastWrongAt}]`（错题 / 重复做错） |
| GET | `/api/search/recent?limit=10` | `[{query, count, lastAt}]`（近日重复搜索：`normalized` 分组，count≥2 优先） |
| POST | `/api/search/log` | `{query}` → 200 `{ok:true}`（去空格小写后写 `search_logs`） |

- `streakDays`：自今日回推，连续有 ≥1 条 `review_logs` 的 dayKey 数（若今日为 0，自昨日回推）。
- 周报：ISO 周（周一为首日），dayKey 窗口按 Asia/Shanghai。

### 3.6 设置 / 图钉

| 方法 | 路径 | 请求 | 响应 |
|---|---|---|---|
| GET | `/api/settings` | — | `SettingsDTO` |
| PATCH | `/api/settings` | 任意子集 `{recallMode?, showProgress?, theme?, targetRetention?}` | 合并后的 `SettingsDTO` |
| GET | `/api/pins` | — | `[{id, targetType, targetId, createdAt}]` |
| POST | `/api/pins` | `{targetType:'question'\|'kp', targetId}` | 200 `{pin}` / 幂等返回已有 |
| DELETE | `/api/pins/:id` | — | 204 |

### 3.7 内部 / 健康

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 无 | `{ok:true, time}` |
| POST | `/api/internal/cron/daily-roll` | `Authorization: Bearer $CRON_SECRET` | 为所有用户 ensure 今日队列（幂等）；返回 `{dayKey, users, added, evicted}` |

### 3.8 错误码

| HTTP | code | 场景 |
|---|---|---|
| 400 | VALIDATION | zod 校验失败（`details` 给出字段） |
| 401 | UNAUTHORIZED / BAD_CREDENTIALS | 未登录 / 密码错 |
| 403 | FORBIDDEN | 越权访问他人资源 |
| 404 | NOT_FOUND | 资源不存在 |
| 409 | EMAIL_TAKEN / CONFLICT | 注册冲突 / 幂等冲突 |
| 422 | UNPROCESSABLE | 业务规则不允许 |
| 429 | RATE_LIMITED | 频率限制 |
| 500 | INTERNAL | 未预期错误（不泄露堆栈） |

---

## 4. 客户端数据访问边界（`apps/web`）

- `apps/web/src/lib/api.ts`：薄 fetch 封装（credentials: 'include'，错误统一抛 `ApiError`）。
- 所有写操作（review / heartbeat / search log / pin）带 `idempotencyKey`（review 必有；其余可省）。
- **Outbox**：review 提交失败进 `localStorage` 队列（key: `outbox:v1`），联网后按 FIFO 重放；`idempotencyKey` 保证服务端只生效一次。心跳失败直接丢弃（不重放）。
- 读路径：`/api/queue/today` 与 `/api/stats/today` 是首页唯一的初始请求；统计数据可滞后刷新（30s 轮询或事件触发）。

---

## 5. 测试要求（db-api 交付）

- `packages/contracts` 的 zod schema 必须能被 `packages/core` 与 `apps/api` 同时使用。
- API 层测试用 `app.request()`（Hono 自带）对内存/测试事务跑，不依赖真实网络。
- 每个端点至少 1 条成功 + 1 条失败用例；`/api/review` 必须有：正常、重复 idempotencyKey、乱序 rating、越界 elapsedMs、队列项已 done 的五类用例。
- SQL migration 必须幂等可重放（`create table if not exists` 或 migration 编号管理；用 migration 编号 + `schema_migrations` 表亦可，由 T01 定）。
