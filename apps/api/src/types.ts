/** Hono 环境类型：鉴权中间件写入的当前用户。 */
export interface AppEnv {
  Variables: {
    userId: string;
    tokenHash: string;
  };
}
