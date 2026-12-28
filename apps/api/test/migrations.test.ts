import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  INDEX_NAMES,
  MIGRATION_FILES,
  MIGRATION_STATEMENTS,
  TABLE_NAMES,
  applyMigrations,
} from '@accounting/db';

const migrationsDir = new URL('../../../packages/db/migrations/', import.meta.url);

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 模拟 Postgres 的 DDL 幂等语义：对象已存在且语句没有 IF NOT EXISTS 时失败。 */
function createDdlSimulator() {
  const tables = new Set<string>();
  const indexes = new Set<string>();
  const executed: string[] = [];
  return {
    tables,
    indexes,
    executed,
    async query<T = Record<string, unknown>>(text: string): Promise<T[]> {
      executed.push(text);
      const createTable = /^CREATE TABLE (IF NOT EXISTS )?(\w+)/i.exec(text.trim());
      if (createTable) {
        const [, ifNotExists, name] = createTable;
        if (!ifNotExists && tables.has(name)) {
          throw new Error(`relation "${name}" already exists`);
        }
        tables.add(name);
        return [];
      }
      const createIndex = /^CREATE (?:UNIQUE )?INDEX (IF NOT EXISTS )?(\w+)/i.exec(text.trim());
      if (createIndex) {
        const [, ifNotExists, name] = createIndex;
        if (!ifNotExists && indexes.has(name)) {
          throw new Error(`index "${name}" already exists`);
        }
        indexes.add(name);
        return [];
      }
      return [] as T[];
    },
  };
}

describe('迁移 0001_init.sql + 0002_insights.sql（02 §1 的 11 张表 + 08 §4 的 2 张表）', () => {
  it('包含且仅包含 13 张表的 CREATE TABLE IF NOT EXISTS', () => {
    const created = MIGRATION_STATEMENTS.map((s) => /^CREATE TABLE IF NOT EXISTS (\w+)/.exec(s.trim())?.[1]).filter(
      Boolean,
    );
    expect(created.sort()).toEqual([...TABLE_NAMES].sort());
    expect(TABLE_NAMES.length).toBe(13);
    expect(new Set(TABLE_NAMES).size).toBe(13);
  });

  it('每条 DDL 都带 IF NOT EXISTS（可重复执行），重复 applyMigrations 两次不报错且对象数稳定', async () => {
    for (const s of MIGRATION_STATEMENTS) {
      expect(norm(s)).toMatch(/^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS /);
    }
    const sim = createDdlSimulator();
    await applyMigrations(sim);
    const tablesAfterFirst = new Set(sim.tables);
    const indexesAfterFirst = new Set(sim.indexes);
    // 第二次：幂等；没有 IF NOT EXISTS 就会抛 "already exists"。
    await expect(applyMigrations(sim)).resolves.toBeUndefined();
    expect(sim.tables).toEqual(tablesAfterFirst);
    expect(sim.indexes).toEqual(indexesAfterFirst);
    // 第二次执行后 Postgres 会 NOTICE 跳过，对象集合仍恰好是 13 表 + 15 个索引。
    expect([...sim.tables].sort()).toEqual([...TABLE_NAMES].sort());
    expect([...sim.indexes].sort()).toEqual([...INDEX_NAMES].sort());
    expect(sim.executed.length).toBe(MIGRATION_STATEMENTS.length * 2);
  });

  it('关键约束/索引存在：幂等唯一键、待答题部分唯一索引、email 大小写唯一、pins 唯一', () => {
    const all = MIGRATION_STATEMENTS.map(norm).join('\n');
    // review_logs：idempotency_key 唯一；queue_item_id 可空；
    expect(all).toContain('CREATE UNIQUE INDEX IF NOT EXISTS review_logs_idem_uq ON review_logs (idempotency_key)');
    expect(
      MIGRATION_STATEMENTS.find((x) => x.startsWith('CREATE TABLE IF NOT EXISTS review_logs (')) ?? '',
    ).toContain('queue_item_id   uuid,');
    expect(all).toContain('rating smallint not null check (rating between 1 and 4)');
    // daily_queue_items：pending 部分唯一索引（保证同题只有一个 pending，done/skipped 后可重入）
    expect(all).toContain(
      "CREATE UNIQUE INDEX IF NOT EXISTS dqi_pending_uq ON daily_queue_items (user_id, question_id) WHERE status = 'pending'",
    );
    expect(all).toContain("check (status in ('pending','done','skipped','evicted'))");
    expect(all).toContain("check (origin in ('review','new','pin','search','mistake'))");
    // users.email 唯一（忽略大小写）
    expect(all).toContain('CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (lower(email))');
    // sessions：token_hash 唯一（sid 只存哈希）
    expect(all).toContain('CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_uq ON sessions (token_hash)');
    // pins 唯一键
    expect(all).toContain('CREATE UNIQUE INDEX IF NOT EXISTS pins_uq ON pins (user_id, target_type, target_id)');
    // 学习每日台账 / 题目状态 的主键（按语句块断言，避免被列默认值里的括号干扰）
    const tableStmt = (name: string) =>
      MIGRATION_STATEMENTS.find((x) => x.startsWith(`CREATE TABLE IF NOT EXISTS ${name} (`)) ?? '';
    expect(tableStmt('study_time_daily')).toContain('primary key (user_id, day_key)');
    expect(tableStmt('question_state')).toContain('primary key (user_id, question_id)');
    // feed_events 事件类型枚举
    expect(all).toContain("check (event_type in ('impression','dwell','submit','skip','wave_end'))");
    // 每个业务表都有 user_id 外键级联（13 表里除 users 外 12 张）
    expect((all.match(/references users\(id\) on delete cascade/g) ?? []).length).toBe(12);
  });

  it('第二轮 0002 约束：forget_events.kind 枚举 / adjustments 默认空数组 / feynman_notes.review 可空', () => {
    const all = MIGRATION_STATEMENTS.map(norm).join('\n');
    expect(all).toContain("check (kind in ('forgot','fuzzy'))");
    expect(all).toContain("adjustments jsonb not null default '[]'::jsonb");
    expect(all).toContain('revoked_at timestamptz');
    const feynman = MIGRATION_STATEMENTS.find((x) => x.startsWith('CREATE TABLE IF NOT EXISTS feynman_notes (')) ?? '';
    expect(feynman).toContain('score      int,');
    expect(feynman).toContain('review     jsonb,');
    expect(all).toContain('CREATE INDEX IF NOT EXISTS forget_events_user_kp_idx ON forget_events (user_id, kp_id, created_at desc)');
    expect(all).toContain('CREATE INDEX IF NOT EXISTS feynman_notes_user_kp_idx ON feynman_notes (user_id, kp_id, created_at desc)');
  });

  it('migrations/*.sql 与 src/migrations.ts 的语句逐文件逐条一致', () => {
    expect(MIGRATION_FILES.map((f) => f.file)).toEqual(['0001_init.sql', '0002_insights.sql']);
    for (const { file, statements } of MIGRATION_FILES) {
      const raw = readFileSync(fileURLToPath(new URL(file, migrationsDir)), 'utf8');
      const withoutComments = raw
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');
      const fromFile = withoutComments
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      expect(fromFile.map(norm)).toEqual(statements.map(norm));
    }
    expect(MIGRATION_FILES.flatMap((f) => f.statements).map(norm)).toEqual(MIGRATION_STATEMENTS.map(norm));
  });
});
