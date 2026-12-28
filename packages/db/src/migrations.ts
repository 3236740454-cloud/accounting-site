/**
 * 迁移清单（02 §1 的 11 张表 + 约束/索引，逐字对齐冻结契约；08 §4 第二轮追加 2 张表）。
 *
 * 每条语句都可重复执行：CREATE TABLE / INDEX 全部带 IF NOT EXISTS；
 * 因此 applyMigrations 可安全地重复调用。migrations/0001_init.sql 与
 * migrations/0002_insights.sql 是同一组语句的文本副本（测试会比对二者一致），
 * 方便手工在 Neon SQL Editor 里执行或作文档。
 */

export const MIGRATION_0001_STATEMENTS: readonly string[] = [
  /* 1.1 users */
  `CREATE TABLE IF NOT EXISTS users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  display_name  text not null,
  password_hash text not null,
  settings      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (lower(email))`,

  /* 1.2 sessions */
  `CREATE TABLE IF NOT EXISTS sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_uq ON sessions (token_hash)`,
  `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id)`,

  /* 1.3 study_sessions */
  `CREATE TABLE IF NOT EXISTS study_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at     timestamptz,
  active_ms    bigint not null default 0,
  day_key      date not null
)`,
  `CREATE INDEX IF NOT EXISTS study_sessions_user_day_idx ON study_sessions (user_id, day_key)`,

  /* 1.4 study_time_daily */
  `CREATE TABLE IF NOT EXISTS study_time_daily (
  user_id            uuid not null references users(id) on delete cascade,
  day_key            date not null,
  active_ms          bigint not null default 0,
  question_ms        bigint not null default 0,
  questions_answered int not null default 0,
  questions_correct  int not null default 0,
  sessions_count     int not null default 0,
  primary key (user_id, day_key)
)`,

  /* 1.5 question_state */
  `CREATE TABLE IF NOT EXISTS question_state (
  user_id        uuid not null references users(id) on delete cascade,
  question_id    text not null,
  state          smallint not null default 0,
  stability      real not null default 0,
  difficulty     real not null default 0,
  reps           int not null default 0,
  lapses         int not null default 0,
  last_review_at timestamptz,
  next_due_at    timestamptz,
  elapsed_days   int not null default 0,
  scheduled_days int not null default 0,
  last_rating    smallint,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (user_id, question_id)
)`,
  `CREATE INDEX IF NOT EXISTS question_state_due_idx ON question_state (user_id, next_due_at)`,

  /* 1.6 review_logs（仅追加；idempotency_key 唯一） */
  `CREATE TABLE IF NOT EXISTS review_logs (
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
  state_before    jsonb,
  state_after     jsonb,
  result          jsonb
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS review_logs_idem_uq ON review_logs (idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS review_logs_user_day_idx ON review_logs (user_id, day_key)`,
  `CREATE INDEX IF NOT EXISTS review_logs_user_q_idx ON review_logs (user_id, question_id, reviewed_at desc)`,

  /* 1.7 daily_queue_items */
  `CREATE TABLE IF NOT EXISTS daily_queue_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  question_id text not null,
  day_key     date not null,
  origin      text not null check (origin in ('review','new','pin','search','mistake')),
  status      text not null default 'pending' check (status in ('pending','done','skipped','evicted')),
  position    int not null default 0,
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  skipped_at  timestamptz,
  evicted_at  timestamptz
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS dqi_pending_uq ON daily_queue_items (user_id, question_id) WHERE status = 'pending'`,
  `CREATE INDEX IF NOT EXISTS dqi_user_status_day_idx ON daily_queue_items (user_id, status, day_key)`,

  /* 1.8 search_logs */
  `CREATE TABLE IF NOT EXISTS search_logs (
  id         bigserial primary key,
  user_id    uuid not null references users(id) on delete cascade,
  query      text not null,
  normalized text not null,
  day_key    date not null,
  created_at timestamptz not null default now()
)`,
  `CREATE INDEX IF NOT EXISTS search_logs_user_created_idx ON search_logs (user_id, created_at desc)`,

  /* 1.9 pins */
  `CREATE TABLE IF NOT EXISTS pins (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('question','kp')),
  target_id   text not null,
  created_at  timestamptz not null default now()
)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pins_uq ON pins (user_id, target_type, target_id)`,

  /* 1.10 feed_events（推流护栏指标） */
  `CREATE TABLE IF NOT EXISTS feed_events (
  id            bigserial primary key,
  user_id       uuid not null references users(id) on delete cascade,
  question_id   text not null,
  queue_item_id uuid,
  event_type    text not null check (event_type in ('impression','dwell','submit','skip','wave_end')),
  dwell_ms      int,
  day_key       date not null,
  created_at    timestamptz not null default now()
)`,
  `CREATE INDEX IF NOT EXISTS feed_events_user_day_idx ON feed_events (user_id, day_key)`,

  /* 1.11 user_systems（综合素质 · 学习体系搭建，P2 可选） */
  `CREATE TABLE IF NOT EXISTS user_systems (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
)`,
];

/** 第二轮（08 §4）：知识引擎 · 复盘 · 费曼笔记。 */
export const MIGRATION_0002_STATEMENTS: readonly string[] = [
  /* 2.1 forget_events（"忘了"标记；撤销写 revoked_at，行只追加不删除） */
  `CREATE TABLE IF NOT EXISTS forget_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kp_id       text not null,
  kind        text not null check (kind in ('forgot','fuzzy')),
  adjustments jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
)`,
  `CREATE INDEX IF NOT EXISTS forget_events_user_kp_idx ON forget_events (user_id, kp_id, created_at desc)`,

  /* 2.2 feynman_notes（费曼讲解笔记 + 可选 AI 复盘结果） */
  `CREATE TABLE IF NOT EXISTS feynman_notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  kp_id      text not null,
  text       text not null,
  score      int,
  review     jsonb,
  created_at timestamptz not null default now()
)`,
  `CREATE INDEX IF NOT EXISTS feynman_notes_user_kp_idx ON feynman_notes (user_id, kp_id, created_at desc)`,
];

/** 按文件分组的迁移（文件名 ↔ 语句列表，测试用于逐文件比对 migrations/*.sql）。 */
export const MIGRATION_FILES: ReadonlyArray<{ file: string; statements: readonly string[] }> = [
  { file: '0001_init.sql', statements: MIGRATION_0001_STATEMENTS },
  { file: '0002_insights.sql', statements: MIGRATION_0002_STATEMENTS },
];

/** 全部迁移语句（按文件顺序展开）。 */
export const MIGRATION_STATEMENTS: readonly string[] = MIGRATION_FILES.flatMap((m) => m.statements);

export const TABLE_NAMES = [
  'users',
  'sessions',
  'study_sessions',
  'study_time_daily',
  'question_state',
  'review_logs',
  'daily_queue_items',
  'search_logs',
  'pins',
  'feed_events',
  'user_systems',
  'forget_events',
  'feynman_notes',
] as const;

/** 迁移涉及的全部索引名（测试用于断言产物）。 */
export const INDEX_NAMES = [
  'users_email_lower_uq',
  'sessions_token_hash_uq',
  'sessions_user_idx',
  'study_sessions_user_day_idx',
  'question_state_due_idx',
  'review_logs_idem_uq',
  'review_logs_user_day_idx',
  'review_logs_user_q_idx',
  'dqi_pending_uq',
  'dqi_user_status_day_idx',
  'search_logs_user_created_idx',
  'pins_uq',
  'feed_events_user_day_idx',
  'forget_events_user_kp_idx',
  'feynman_notes_user_kp_idx',
] as const;

/** 依次执行全部迁移语句（幂等）。 */
export async function applyMigrations(executor: {
  query: <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => Promise<T[]>;
}): Promise<void> {
  for (const statement of MIGRATION_STATEMENTS) {
    await executor.query(statement);
  }
}
