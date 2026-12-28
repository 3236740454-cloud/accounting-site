/**
 * @accounting/db — 数据层（02 数据与 API 契约 §1/§2/§4/§6）。
 *
 * 对外导出：
 * - SqlExecutor / sql / neonExecutor：数据库抽象与 Neon HTTP 实现；
 * - MIGRATION_STATEMENTS / applyMigrations / TABLE_NAMES：11 张表迁移；
 * - repos/*：按事务顺序封装的查询函数（全部接受注入的 SqlExecutor 与显式时间）；
 * - createMemoryExecutor：内存执行器（测试用，不连真实 DB）。
 */
export type { SqlExecutor, SqlQuery } from './executor';
export { sql, neonExecutor } from './executor';
export { SQL, MAX_DAILY_ACTIVE_MS } from './sql';
export {
  MIGRATION_STATEMENTS,
  MIGRATION_FILES,
  MIGRATION_0001_STATEMENTS,
  MIGRATION_0002_STATEMENTS,
  TABLE_NAMES,
  INDEX_NAMES,
  applyMigrations,
} from './migrations';
export { createMemoryExecutor } from './fake';
export type { MemoryExecutor, MemoryCall } from './fake';
export type {
  CardState,
  QueueItem,
  QueueOrigin,
  QueueStatus,
  UserRow,
  UserListRow,
  SessionUserRow,
  StudySessionRow,
  StudyTimeDailyRow,
  QuestionStateRow,
  QueueItemRow,
  QueueJoinedRow,
  ReviewLogRow,
  ReviewCommitRow,
  SearchLogRow,
  PinRow,
  FeedEventRow,
  ForgetEventRow,
  FeynmanNoteRow,
  ForgetAdjustment,
} from './types';
export {
  toIso,
  toIsoRequired,
  dayKeyOf,
  cardStateFromRow,
  queueItemFromRow,
  queueItemState,
  pinFromRow,
  searchRowToResult,
  parseJsonColumn,
  feynmanNoteFromRow,
} from './types';

export * as usersRepo from './repos/users';
export * as sessionsRepo from './repos/sessions';
export * as studyRepo from './repos/study';
export * as queueRepo from './repos/queue';
export * as reviewRepo from './repos/review';
export * as statsRepo from './repos/stats';
export * as searchRepo from './repos/search';
export * as pinsRepo from './repos/pins';
export * as feedRepo from './repos/feed';
export * as insightsRepo from './repos/insights';
export * as feynmanRepo from './repos/feynman';
