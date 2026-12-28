/**
 * SqlExecutor：packages/db 的唯一数据库抽象（02 §1-§5）。
 *
 * - query(text, params)：单条语句（自动提交），返回行数组。
 * - transaction(queries)：在同一事务里按给定顺序执行多条语句（非交互式批处理），
 *   返回每条语句的行数组；任一条失败则整个事务回滚。
 *
 * 生产实现：neonExecutor(url) —— @neondatabase/serverless 的 HTTP 模式（无状态 fetch），
 * 兼容 Cloudflare Workers；连接串仅由调用方从 process.env.DATABASE_URL 读取后传入。
 * 测试实现：createMemoryExecutor()（./fake.ts）。
 */
import { neon } from '@neondatabase/serverless';

export interface SqlQuery {
  text: string;
  params: readonly unknown[];
}

export interface SqlExecutor {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
  transaction<T = Record<string, unknown>>(queries: readonly SqlQuery[]): Promise<T[][]>;
}

/** 组装一条语句（便于 repo 代码收拢参数顺序）。 */
export function sql(text: string, params: readonly unknown[] = []): SqlQuery {
  return { text, params };
}

/** 真实 Neon HTTP 执行器。不做任何隐式环境读取。 */
export function neonExecutor(connectionString: string): SqlExecutor {
  const httpSql = neon(connectionString);
  return {
    async query<T = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<T[]> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows = (await httpSql.query(text, [...params] as any[])) as unknown as T[];
      return rows ?? [];
    },
    async transaction<T = Record<string, unknown>>(
      queries: readonly SqlQuery[],
    ): Promise<T[][]> {
      if (queries.length === 0) return [];
      const pending = queries.map((q) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        httpSql.query(q.text, [...q.params] as any[]),
      );
      const results = (await httpSql.transaction(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        pending as any[],
      )) as unknown as T[][];
      return (results ?? []).map((rows) => rows ?? []);
    },
  };
}
