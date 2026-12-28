-- accounting-site 0002_insights.sql（第二轮：知识引擎 · 复盘 · 费曼笔记，08 §4）
-- 与 src/migrations.ts 的 MIGRATION_0002_STATEMENTS 逐条一致（测试比对）；可重复执行。

CREATE TABLE IF NOT EXISTS forget_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kp_id       text not null,
  kind        text not null check (kind in ('forgot','fuzzy')),
  adjustments jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);

CREATE INDEX IF NOT EXISTS forget_events_user_kp_idx ON forget_events (user_id, kp_id, created_at desc);

CREATE TABLE IF NOT EXISTS feynman_notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  kp_id      text not null,
  text       text not null,
  score      int,
  review     jsonb,
  created_at timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS feynman_notes_user_kp_idx ON feynman_notes (user_id, kp_id, created_at desc);
