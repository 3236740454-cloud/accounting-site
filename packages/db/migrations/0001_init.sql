-- accounting-site 0001_init.sql（02 §1 的 11 张表 + 约束/索引）
-- 与 src/migrations.ts 的 MIGRATION_STATEMENTS 逐条一致（测试比对）；可重复执行。

CREATE TABLE IF NOT EXISTS users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  display_name  text not null,
  password_hash text not null,
  settings      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (lower(email));

CREATE TABLE IF NOT EXISTS sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_uq ON sessions (token_hash);

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS study_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at     timestamptz,
  active_ms    bigint not null default 0,
  day_key      date not null
);

CREATE INDEX IF NOT EXISTS study_sessions_user_day_idx ON study_sessions (user_id, day_key);

CREATE TABLE IF NOT EXISTS study_time_daily (
  user_id            uuid not null references users(id) on delete cascade,
  day_key            date not null,
  active_ms          bigint not null default 0,
  question_ms        bigint not null default 0,
  questions_answered int not null default 0,
  questions_correct  int not null default 0,
  sessions_count     int not null default 0,
  primary key (user_id, day_key)
);

CREATE TABLE IF NOT EXISTS question_state (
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
);

CREATE INDEX IF NOT EXISTS question_state_due_idx ON question_state (user_id, next_due_at);

CREATE TABLE IF NOT EXISTS review_logs (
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
);

CREATE UNIQUE INDEX IF NOT EXISTS review_logs_idem_uq ON review_logs (idempotency_key);

CREATE INDEX IF NOT EXISTS review_logs_user_day_idx ON review_logs (user_id, day_key);

CREATE INDEX IF NOT EXISTS review_logs_user_q_idx ON review_logs (user_id, question_id, reviewed_at desc);

CREATE TABLE IF NOT EXISTS daily_queue_items (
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
);

CREATE UNIQUE INDEX IF NOT EXISTS dqi_pending_uq ON daily_queue_items (user_id, question_id) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS dqi_user_status_day_idx ON daily_queue_items (user_id, status, day_key);

CREATE TABLE IF NOT EXISTS search_logs (
  id         bigserial primary key,
  user_id    uuid not null references users(id) on delete cascade,
  query      text not null,
  normalized text not null,
  day_key    date not null,
  created_at timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS search_logs_user_created_idx ON search_logs (user_id, created_at desc);

CREATE TABLE IF NOT EXISTS pins (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('question','kp')),
  target_id   text not null,
  created_at  timestamptz not null default now()
);

CREATE UNIQUE INDEX IF NOT EXISTS pins_uq ON pins (user_id, target_type, target_id);

CREATE TABLE IF NOT EXISTS feed_events (
  id            bigserial primary key,
  user_id       uuid not null references users(id) on delete cascade,
  question_id   text not null,
  queue_item_id uuid,
  event_type    text not null check (event_type in ('impression','dwell','submit','skip','wave_end')),
  dwell_ms      int,
  day_key       date not null,
  created_at    timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS feed_events_user_day_idx ON feed_events (user_id, day_key);

CREATE TABLE IF NOT EXISTS user_systems (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
