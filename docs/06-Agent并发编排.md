# 06 · Agent 并发编排与任务板

> 版本 v1.0 · 2026-12-28 · 状态：冻结
> 本文件定义：角色与写范围、任务板（T00–T10）、依赖与波次、并发协作规则、契约变更流程、新会话启动序列。

---

## 1. 角色与写范围（互不重叠，硬约束）

| 角色（agent 名） | 职责 | 写范围（只准动这些） |
|---|---|---|
| **lead**（root 自己） | 契约、脚手架、部署、集成、验收、合并、依赖治理 | `docs/**`、`AGENTS.md`、`README.md`、`package.json`、`package-lock.json`、`tsconfig.base.json`、`.gitignore`、`functions/**`、`wrangler.*`、`.github/**`、`packages/contracts/**`、`apps/web/src/{main.tsx,App.tsx,router.tsx,styles/**,lib/api.ts,lib/content.ts,lib/clock.ts}`（Phase 0 写完即移交 left-nav）、`apps/web/{index.html,vite.config.ts,tsconfig.json,package.json}` |
| **core-algo** | FSRS / 队列 / 排序 / 统计 / 置信度 纯函数 + 测试 | `packages/core/**` |
| **db-api** | schema migration、查询层、Hono API、API 集成测试 | `packages/db/**`、`apps/api/**` |
| **left-nav** | 前端壳：路由、双层侧栏、TopBar、右侧面板、组件库、token、登录/设置、搜索、学科页、内容加载器、design-system 页、**风格预览 T05** | `apps/web/src/{components,styles,stores,features/auth,features/settings,features/subjects,features/search,features/right-panel}/**`、`apps/web/src/{main.tsx,App.tsx,router.tsx}`、`apps/web/src/lib/{api.ts,content.ts,clock.ts}`、`apps/web/src/styles/**`、`docs/previews/**`（只写预览产物） |
| **feed-card** | 今日推流：FeedCard 四题型、波次、进度环接入、outbox、离线重放 | `apps/web/src/features/feed/**`、`apps/web/src/lib/outbox.ts` |
| **graph-3d** | 综合素质：3D 知识球 + 7 tab + 2D 兜底 | `apps/web/src/features/comprehensive/**` |
| **content-pipeline** | 内容仓库初版、校验/构建脚本、监测 prompt 与 workflow、月度同步 | 独立仓库 `F:\Workspace\Projects\Dev\accounting-site-content\**`、`scripts/**`、`prompts/**` |

- **任何角色不得写别人范围**；需要对方改动 → 给 lead 发消息（lead 协调或自己改）。
- **依赖治理**：`package.json` / `package-lock.json` 只有 lead 能动；任何 agent 需要新依赖 → 向 lead 提「要一个包 + 为什么不用现成 + 版本」，lead 统一安装。Phase 0 已预置的依赖清单见 `AGENTS.md`，够用就别加。
- **git**：只有 lead 执行 `git add/commit/push`；agent 不提交、不切分支、不 push。
- 技能加载：开工前按角色用 `skill` 工具加载对应 skill（见各任务「必读 skill」）。

---

## 2. 任务板（T00–T10）

> 状态字段：`pending / ready / in_progress / done / blocked`。**lead 建板，agent 自己 claim（带当前 revision）完成再 complete**。

| ID | 任务 | 负责角色 | 依赖（blocked_by） | 必读 skill | 交付物 | 验收（lead 检查） |
|---|---|---|---|---|---|---|
| **T00** | 契约 + 脚手架 | lead | — | agent-workflow | 本套 8 份文档 + 根 `AGENTS.md` + monorepo 骨架（package.json/tsconfig/vite/占位页）+ `packages/contracts` 全量类型与 zod + core/web 签名骨架 | `npm run typecheck` 过；`npm run build` 过（占位页） |
| **T01** | 部署形态验证 | lead | T00 | — | 验证 Pages Functions 能否打包 workspace 依赖（失败则回退独立 Worker + 代理函数）；结果写入 00-交接文档 §部署；`CONTENT_BASE_URL` 定稿 | 写清结论 + 命令日志；`functions/` 或 `wrangler.toml` 路径落地 |
| **T02** | `packages/core` | core-algo | T00 | — | 03 全部模块 + 测试 + 黄金用例 | `npm test -w packages/core` 全绿；覆盖 03 §9 矩阵 |
| **T03** | `packages/db` + `apps/api` | db-api | T00, T02（可用契约签名先写） | — | migration、查询函数、Hono 路由、API 集成测试、本地 dev server | `npm test -w apps/api` 全绿；端到端 curl 脚本过（脚本放 `apps/api/test/e2e.mjs`） |
| **T04** | 内容仓库初版 | content-pipeline | T00 | cpa-knowledge-base | 内容仓库目录结构 + 首期内容（§04 §6.3 下限）+ `scripts/validate-content`/`build-manifest`/`check-duplicates`/`coverage-report` | 校验 0 错误；manifest revision 可复现；覆盖度报告生成；计数达下限 |
| **T05** | 风格预览 3 版 | left-nav | T00 | style-variant-preview、ui-design-system | `docs/previews/风格-A.html` / `-B.html` / `-C.html`（+ 可选 `-D.html`）+ 对比图 | 3 版同一屏内容、南哥可见；等南哥选定并写 `docs/design/风格选定.md`（可由 T05 先写「待选」） |
| **T06** | 前端壳 | left-nav | T00, T05（非阻塞） | ui-design-system、responsive-device-qa | 路由、双层侧栏、TopBar（搜索+圆环）、右侧面板 4 模块、组件库（05 §9）、登录/注册、设置、搜索、学科页、内容加载器、design-system 页、`/` 与 `/subjects/comprehensive` 占位接 feed/graph 组件 | 05 §10 的单元/组件/E2E 全过；375/768/1440 无横向溢出；首屏无 3D chunk |
| **T07** | 今日推流 | feed-card | T00（T02/T03 落地后联调） | — | FeedCard 四题型、上滑/键盘、提交、评分映射、outbox、波次结算、进度环联动、跳过、图钉、来源/置信度展示 | E2E：答一题圆环 +1、刷新不丢、离线暂存能重放 |
| **T08** | 综合素质 + 3D | graph-3d | T00 | web3d-interactive-scene、viz-knowledge-graph、responsive-device-qa | 3D 知识球（懒加载 + 2D 兜底）+ 7 tab + 雷达图 + 图鉴 | 移动端降级 2D 可用；帧率达标报告；7 tab 数据来源正确 |
| **T09** | DSH 月度同步 workflow | content-pipeline | T04 | agent-workflow | `prompts/content-monthly-sync.md` + `monitor/` 模拟运行记录 + `docs/design/` 无关 | 按 04 §6.2 走通 S1–S7（fixture）；`monitor/queue.json` 更新；不越界写源码 |
| **T10** | 集成验收 + 部署 | lead | T02–T08 | responsive-device-qa | 全量测试、构建、Playwright E2E、部署到 Cloudflare Pages、手机/桌面截图归档、`07-验收清单` 全勾、更新 00 文档 | 01 §7 全部满足；验收清单全过 |

**关键路径**：T00 → T04（内容要先有，站点才有东西展示；可用 fixture 并行）→ T02/T03 → T07/T08 联调 → T10。

---

## 3. 并发结构与波次

```
                    ┌─────────────────────────────┐
                    │ 阶段 0 · lead（串行，先做）    │
                    │ T00 契约+脚手架  T01 部署验证 │
                    └──────────────┬──────────────┘
        ┌──────────┬──────────┬────┴──────┬──────────┬──────────┐
        ▼          ▼          ▼           ▼          ▼          ▼
    core-algo   db-api   left-nav   feed-card   graph-3d  content-pipeline
     T02         T03       T05→T06     T07         T08        T04 → T09
        │          │          │           │          │          │
        └──────────┴──────────┴─────┬─────┴──────────┴──────────┘
                                    ▼
                    ┌─────────────────────────────┐
                    │ 阶段 2 · lead 集成验收部署 T10 │
                    │ 测试全绿 + E2E + 截图 + 上线   │
                    └─────────────────────────────┘
```

- **阶段 0（lead 独占）**：T00 + T01。产物落地后其他人才开工（避免脚手架冲突）。
- **阶段 1（并行 6 个 teammate，上限 6）**：六个角色同时开工；各写自己的范围；跨依赖按契约编码，不互相等。
  - `T05 → T06` 同一人（left-nav）内串行，T05 先出预览（南哥要选），T06 不等选定、用占位 token 继续。
  - `T09` 在 T04 完成后由 content-pipeline 接着做（同一 agent 连续，不另起）。
  - `voice-check`：T04 内容量大，content-pipeline 可先产 20 条样例题 + 脚本，再批量；lead 每收一批看一次。
- **阶段 2（lead）**：并行 teammate 全部 complete 后，lead 做：依赖重装、全量 `typecheck/test/build`、E2E、部署、截图、验收清单、更新 00 文档。
- **收尾**：lead 关闭任务板中所有任务（complete），或把未完成项写进 00 的「遗留」。

### 3.1 并行阶段的关键同步点（teammate 之间不直接协调，全部走 lead）

| 同步点 | 谁等谁 | 处理 |
|---|---|---|
| `packages/core` 的 `schedule`/`rankQueue`/`ensureQueue` 签名 | db-api、feed-card | Phase 0 lead 已把签名写进 `packages/core/src/index.ts` 骨架（抛 `NotImplemented`）；core-algo 按 03 实现，不得改签名（要改 → 契约变更单） |
| `lib/api.ts` 函数签名 | feed-card、graph-3d | Phase 0 lead 写签名骨架；left-nav 填实现后通知 lead；其他 agent 只按签名调用 |
| `lib/content.ts` 的 `useContent()` | feed-card、graph-3d | 同上，Phase 0 骨架 |
| `QuestionDTO` 取字段 | feed-card/graph-3d | 直接读 04 §2 与 `packages/contracts` |
| API 真实可联调 | feed-card | lead 在 T03 complete 后通知；此前 feed-card 用 `apps/web/src/features/feed/mock.ts` 适配层（接口与 api.ts 相同）开发 |

---

## 4. 并发协作规则（所有 teammate 必守）

1. **只写自己的范围**（§1）；越界改文件视为阻塞问题，lead 可回退。
2. **先读后写**：开工先读 `docs/00`（交接）、`docs/01`（不变量）、本文件、自己任务对应文档章节，再动手。
3. **不猜契约**：字段/函数/表名以 02/03/04 与 `packages/contracts` 为准；文档没写的先查 `packages/contracts`；仍没有 → 给 lead 发消息（不自己发明）。
4. **契约变更单一律走 lead**：消息格式 `契约变更单：<文档> §<节>：<现状> → <建议>；理由：…；影响：…`。lead 更新文档（版本 +0.1）并广播。
5. **不装依赖**（见 §1 依赖治理）；不跑 `npm install`（lead 负责）；不跑 git 提交/push。
6. **测试必须自己跑通再交**：交付前跑自己包的 `typecheck` + `test`（命令见 AGENTS.md）；红着不许 complete。
7. **任务板纪律**：`team_task_get` 拿最新 revision → `claim` → 完成后 `complete`；中途阻塞在任务备注里写一句，并给 lead 发消息。
8. **不碰运行时数据**：不直连 DB 的 production；本地 dev 用 `.env.local`（不入库）。
9. **不做没要求的**：不加新功能、不顺手重构别人代码、不改路由/契约。
10. **汇报格式**（complete 前给 lead 的消息）：改了哪些文件（路径）、跑了什么命令与结果（通过/失败原文）、遗留 TODO、需要 lead 做的决定。

---

## 5. 开工预设（Phase 0 会提交的脚手架内容，teammate 直接接着写）

```
accounting-site/
  AGENTS.md                    # 项目纪律（第一读）
  package.json                 # npm workspaces: packages/*, apps/*
  tsconfig.base.json
  packages/contracts/          # lead：TS 类型 + zod + fixture
  packages/core/               # 签名骨架（lead）→ core-algo 实现
  packages/db/                 # 空目录 + package.json（lead）→ db-api
  apps/api/                    # 空骨架 → db-api
  apps/web/                    # Vite 骨架 + 占位路由页面（lead）→ 三个前端 agent 分头填
  functions/api/[[route]].ts   # lead（部署适配）
  scripts/                     # content-pipeline
  prompts/                     # content-pipeline
  docs/                        # 本套文档
```

命令（写进 AGENTS.md）：
```
npm install（仅 lead）
npm run typecheck
npm test
npm run build
npm run dev -w apps/api
npm run dev -w apps/web
```

---

## 6. 新会话启动序列（给下一个 lead）

1. 读 `docs/00-交接文档.md`（含现状、缺口、下一步）。
2. 读 `docs/01-设计契约.md` 的 §1（决策表）与 §6（不变量）——**不可重议**。
3. 读本文件 §1–§4。
4. 看 `docs/07-验收清单.md` 当前勾选状态。
5. 建任务板（T00–T10 里把未完成的建成共享任务；依赖用 `blocked_by`）→ 认领 T00/T01 或先做 `next step`（00 §6）。
6. 开工前加载 skill：`agent-workflow`（编排决策）、按需 `ui-design-system` / `style-variant-preview` / `responsive-device-qa` / `viz-knowledge-graph` / `web3d-interactive-scene` / `cpa-knowledge-base`（它们已装在本机 skills 目录，`skill` 工具可查）。
7. 并行启动 6 个 teammate 时，**每个 prompt 必带**：`docs/00` 路径、`docs/01` 不变量、本文件 §1 你负责的范围、对应任务 ID、对应契约章节、验收标准、汇报格式。
8. 每完成一个 teammate 的任务：lead 验收（跑测试）→ 更新 07 清单 → 更新 00 交接（勾掉）→ 再派下一个。

---

## 7. 契约变更流程（团队唯一改契约通道）

1. 提议人（任意 teammate 或 lead）发消息给 lead，格式：
   ```
   契约变更单 v<n>
   - 文档/节：03-ab §4.1 E5
   - 现状：……
   - 建议：……
   - 理由：……（为什么不按现状做会错/会卡）
   - 影响：哪些角色/文件/测试要跟着改
   ```
2. lead 24h 内（会话内）裁决：接受 → 改文档（版本号 +0.1，changelog 记录）→ 广播给所有 teammate（`send_message`）→ 相关任务重开/补测；拒绝 → 回复理由。
3. 变更落文档后，代码才跟改；**不允许「代码先改、文档后补」**。

---

## 8. 风险与预案

| 风险 | 预案 |
|---|---|
| Cloudflare Pages Functions 打包 workspace 依赖失败 | T01 里先验证；失败 → 独立 Worker（`apps/api`）+ 同源代理函数；文档回填 |
| 并发写冲突 | 写范围表 + lead 看 diff；任何越界立即回滚 |
| 内容量太大做不完 | T04 分两批：先出「可用的 20 题 + 8 KP」让前端跑起来，再批量补齐；每批跑校验 |
| 3D 性能/兼容坑 | graph-3d 必须 2D 兜底；首屏不加载；不达标就降级为 2D 为默认 |
| 风格未定阻塞前端 | 占位中性 token；T05 出预览只为让南哥选，不阻塞编码 |
| 依赖/环境不稳 | lead 统一安装；lockfile 入库；node 版本钉在 `.nvmrc`（或 package.json engines ≥ 22） |
| 范围蔓延 | 01 §1「v1 非目标」为准，拒绝新增需求（除非南哥在会话中明确改需求 → 记入契约变更） |

---

## 9. 新会话可直接复制的 teammate 启动提示（示例）

```
你是 accounting-site 项目的 <角色>。工作目录：F:\Workspace\Projects\Dev\accounting-site
第一步：读 docs/00-交接文档.md、docs/01-设计契约.md（§1、§6）、docs/06-Agent并发编排.md（§1、§4）。
你的任务：<T0x 标题>（共享任务板 id: <task_id>）。
你的写范围（只准动这些）：<§1 行>。
必读契约：<02/03/04/05 对应章节>。
验收标准：<任务行 + 07-验收清单对应块>。
交付后给 lead 的消息：改了哪些文件、跑过的命令与结果、遗留 TODO、需要 lead 的决定。
纪律：不装依赖、不 git 提交、不越界写文件、契约有疑问先问 lead。
```
