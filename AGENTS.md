# AGENTS.md · accounting-site 项目纪律

> 本文件是本仓库的最高工程规则；与任何口头/临时消息冲突时，以本文件 + `docs/01-设计契约.md` 为准。

## 0. 项目一句话

CPA 导向的会计专业学习网站：知识库 + 每日题库（FSRS + 总上限 150 题）+ 抖音式卡片信息流 + 多用户 + Cloudflare Pages 部署。文档在 `docs/`（先读 `docs/00-交接文档.md`）。

## 1. 读的顺序（每个 agent 开工前必做）

1. `docs/00-交接文档.md`
2. `docs/01-设计契约.md` §1（D1–D16 决策，不可重议）与 §6（不变量 I-01–I-15）
3. `docs/06-Agent并发编排.md` §1（写范围）、§4（协作纪律）
4. 自己任务对应的契约：02（数据/API）、03（算法）、04（内容）、05（前端）
5. `docs/07-验收清单.md` 对应块

## 2. 写范围（硬约束，越界即回滚）

| 角色 | 只能写 |
|---|---|
| lead | `docs/**`、`AGENTS.md`、`README.md`、根配置（package.json / lockfile / tsconfig.base / .gitignore / .github / functions / wrangler）、`packages/contracts/**` |
| core-algo | `packages/core/**` |
| db-api | `packages/db/**`、`apps/api/**` |
| left-nav | `apps/web/src/{components,styles,stores,features/auth,features/settings,features/subjects,features/search,features/right-panel}/**`、`apps/web/src/{main.tsx,App.tsx,router.tsx}`、`apps/web/src/lib/{api.ts,content.ts,clock.ts}` |
| feed-card | `apps/web/src/features/feed/**`、`apps/web/src/lib/outbox.ts` |
| graph-3d | `apps/web/src/features/comprehensive/**` |
| content-pipeline | `F:\Workspace\Projects\Dev\accounting-site-content\**`、`scripts/**`、`prompts/**` |

完整表格与任务板见 `docs/06-Agent并发编排.md`。

## 3. 命令（脚手架落地后生效）

```bash
npm install              # 仅 lead 运行
npm run typecheck        # 全仓
npm test                 # 全仓（vitest）
npm run build            # 全仓（web 产物 apps/web/dist）
npm run dev -w apps/api  # http://localhost:8787
npm run dev -w apps/web  # http://localhost:5173（/api 代理到 8787）
```

- 环境：Windows + PowerShell，`node v24` / `npm 11`；**没有 pnpm**，不要写 pnpm 命令。
- 本机 8787 已被其他服务占用：同时起前后端时用 `PORT=8788 npm run dev:api` + `VITE_API_PROXY_TARGET=http://localhost:8788 npm run dev:web`；默认值仍是 8787。
- 任何 agent 不得自己 `npm install` 或改 `package.json` / `package-lock.json`（依赖治理归 lead）。

## 4. 铁律

1. **不越界写文件**；需要别人改 → 给 lead 发消息。
2. **不猜契约**：字段/端点/表名以 `docs/02–05` 与 `packages/contracts` 为准；缺失先问 lead，不自己发明。
3. **契约变更单走 lead**（格式见 06 §7）；代码不得先于文档改契约。
4. **不 git 提交 / 不 push**（只有 lead 做）。
5. **不加依赖**（要加 → 找 lead 说明「包名 + 为什么不用现成」）。
6. **交付前自测**：本包 typecheck + test 全绿才能 complete；红着不算完成。
7. **不假装/不编造**：没测过不写通过；没数据出 EmptyState，不塞假数据。
8. **时区**：所有 dayKey 一律 Asia/Shanghai，由 `packages/core/day.ts` 计算（I-01、I-13）。
9. **不改范围外的「顺手优化」**。
10. **汇报**（complete 前给 lead）：改了哪些文件、跑过的命令与结果、遗留 TODO、待 lead 决定的事项。

## 5. 当前阶段

- 契约已冻结（docs/00–07）；**T00 脚手架已完成**：`packages/contracts`（zod schema + 夹具 + 5 测试全绿）、`packages/core` 全部签名骨架（抛 `NotImplementedError`）、`packages/db` / `apps/api` / `apps/web`（5 条占位路由）可 typecheck / test / build（web 首屏 JS gzip 76.6KB）。
- 本地 dev 已验证：API `/api/health`、web 5 个路由 200、Vite `/api` 代理。因 8787 被占，验证用的是 `PORT=8788` + `VITE_API_PROXY_TARGET=http://localhost:8788`（见 §3）。
- 下一步：lead 做 T01（部署形态验证）→ 并行启动 T02–T09；其中 T05（风格 A/B/C 三版预览）优先交付给南哥选型，T06 待选型后定稿 tokens。
