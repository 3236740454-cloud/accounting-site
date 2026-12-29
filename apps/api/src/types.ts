/**
 * 运行时环境（Workers 的 c.env / Node 入口从 process.env 收集的静态值统一视图）。
 * 除已知键外的其他键（Pages 绑定）直接透传。
 */
export interface AppBindings {
  DATABASE_URL?: string;
  CRON_SECRET?: string;
  CONTENT_BASE_URL?: string;
  FEYNMAN_LLM_BASE_URL?: string;
  FEYNMAN_LLM_API_KEY?: string;
  FEYNMAN_LLM_MODEL?: string;
  /** 跨站静态前端（如 GitHub Pages）部署时设置：逗号分隔的允许来源，配合 COOKIE_SAMESITE=None。 */
  CORS_ORIGIN?: string;
  /** sid cookie 的 SameSite 属性：默认 Lax；跨站前端需设为 None（必须 HTTPS）。 */
  COOKIE_SAMESITE?: string;
  [key: string]: unknown;
}

/** Hono 环境类型：鉴权中间件写入的当前用户 + 运行时环境绑定。 */
export interface AppEnv {
  Bindings: AppBindings;
  Variables: {
    userId: string;
    tokenHash: string;
  };
}
