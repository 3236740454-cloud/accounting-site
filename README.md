# accounting-site

CPA 导向的会计专业学习网站：知识库 + 每日题库（FSRS + 推流 + 每日 150）+ 抖音式卡片流 + 多用户账号，Cloudflare Pages + Neon Postgres 部署。

- 设计契约 v1.0（已冻结）：`docs/01-设计契约.md`
- 数据与 API：`docs/02-数据与API契约.md`
- 算法：`docs/03-算法与统计契约.md`
- 内容仓库：`docs/04-内容仓库与知识库契约.md`
- 前端：`docs/05-前端与测试契约.md`
- 并发编排：`docs/06-Agent并发编排.md`
- 验收清单：`docs/07-验收清单.md`

## 结构

```
contracts → core → db → api → web        （唯一类型来源 @accounting/contracts）
packages/contracts    zod schema + DTO 类型 + 测试夹具
packages/core         纯函数：日界 / FSRS / 评分 / 队列 / 排序 / 统计 / 置信度
packages/db           Postgres 连接、迁移、查询（@neondatabase/serverless）
apps/api              Hono API（本地 :8787，生产 Pages Functions 或独立 Worker）
apps/web              React 18 + Vite + TS 前端（本地 :5173）
scripts/              内容校验/构建脚本（占位）
prompts/              DSH 同步提示词（占位）
```

依赖方向禁止 `core→db`、`web→db`、`api→web`；前端不直接访问数据库，只通过 `/api/*` 与只读内容仓库。

## 常用命令（Node ≥ 22，使用 npm workspaces）

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev:api   # http://localhost:8787
npm run dev:web   # http://localhost:5173，/api 代理至 :8787
```

## 当前状态（T00）

- 契约、核心签名骨架、API/Web 最小可构建骨架就位；业务实现见各任务（T02–T09）。
- 风格预览 A/B/C（D 备选）→ `docs/previews/`，选定后由 left-nav 定稿 tokens。
- 环境变量见 `apps/web/.env.example` 与根 `.env.example`（待 T01 定稿）。
