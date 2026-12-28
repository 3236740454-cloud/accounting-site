# 04 · 内容与 DSH 同步契约

> 版本 v1.0 · 2026-12-28 · 状态：冻结
> 内容仓库 = **公开 GitHub 仓库**（建议名 `accounting-site-content`），与源码仓库（私有）分离。
> 站点侧只读（I-10）；写入方只有 content-pipeline（DSH / 脚本）。

---

## 1. 内容仓库目录结构

```
accounting-site-content/
  manifest.json                       # 唯一入口：revision + 文件清单 + 计数
  subjects.json                       # 一级学科列表（5 个）
  subjects/<subjectId>/index.json     # 该学科二级结构（章节树）
  kp/<subjectId>/<kpId>.json          # 知识点卡（一卡一文件）
  questions/<subjectId>/<YYYY-MM>.json# 题目月度分片（一文件若干题）
  search/synonyms.json                # 近义词表（搜索用）
  sources/sources.json                # 来源台账
  monitor/queue.json                  # 月度监测待办/已办（DSH 写）
  monitor/changelog.md                # 监测变更记录（人读）
  CHANGELOG.md
```

- **一卡一文件**（知识点）便于 diff；**题目按月分片**（每片 ≤ 300 题）避免单文件过大。
- 文件编码 UTF-8，JSON 2 空格缩进，键顺序固定（校验脚本会规范化重写，避免噪音 diff）。
- 任何文件不得含二进制、不得含来源网站的整段原文（见 §5 合规约束）。

### 1.1 `manifest.json`

```jsonc
{
  "schemaVersion": 1,
  "revision": "sha256:9f2c…",        // = 所有内容文件（不含 manifest 自身）按路径排序后的 sha256 树的哈希
  "builtAt": "2026-12-28T10:00:00+08:00",
  "counts": { "subjects": 5, "kps": 412, "questions": 1860 },
  "files": [
    { "path": "subjects.json", "sha256": "…", "bytes": 1203 },
    { "path": "kp/accounting/kp.accounting.inventory.json", "sha256": "…", "bytes": 2048 }
  ]
}
```

- 前端只认 `revision`：revision 变了才重新拉内容（I-10）。
- 生成方式：`node scripts/build-manifest.mjs`。

### 1.2 `subjects.json`

```jsonc
[
  { "id": "accounting", "title": "会计学", "order": 1, "role": "main" },
  { "id": "tax", "title": "税法", "order": 2, "role": "branch" },
  { "id": "law", "title": "经济法", "order": 3, "role": "branch" },
  { "id": "strategy-risk", "title": "战略与风控", "order": 4, "role": "branch" },
  { "id": "comprehensive", "title": "综合素质", "order": 5, "role": "system" }
]
```

- `comprehensive` 特殊：不产出题目，只有 KP 卡（体系学习材料），**不进入每日题库自动生成**。
- `id` 一经发布不可改。

### 1.3 `subjects/<subjectId>/index.json`（二级结构/章节树）

```jsonc
{
  "subjectId": "accounting",
  "chapters": [
    { "id": "ch.inventory", "title": "存货", "order": 1,
      "kpIds": ["kp.accounting.inventory.definition", "kp.accounting.inventory.measure"] }
  ]
}
```

---

## 2. 数据模型（zod schema 落 `packages/contracts/src/content.ts`）

### 2.1 KnowledgePoint（KP）

```jsonc
{
  "id": "kp.accounting.inventory.definition",
  "subject": "accounting",
  "title": "存货的定义与确认条件",
  "chapterId": "ch.inventory",
  "parentId": null,                     // 可选层级（体系搭建用）
  "order": 10,
  "summary": "……≤ 200 字……",
  "blocks": [                            // 知识点卡正文块
    { "kind": "text", "text": "……" },
    { "kind": "formula", "latex": "……", "text": "……" },
    { "kind": "table", "headers": ["a","b"], "rows": [["1","2"]] },
    { "kind": "callout", "tone": "warn|tip|trap", "text": "……" },
    { "kind": "case", "title": "…", "text": "…" }
  ],
  "examWeight": 0.7,                    // 0..1
  "tags": ["流动资产", "确认条件"],
  "sources": [
    { "sourceId": "src.cpa-2026-accounting-textbook", "locator": "第3章 第1节" }
  ],
  "confidence": { "score": 0.82, "dims": { "sourceLevel": 0.8, "examCorroboration": 1, "timeliness": 1, "crossSource": 0.7 }, "level": "verified", "computedAt": "2026-12-28T10:00:00+08:00" },
  "status": "published",                // published | review | draft
  "updatedAt": "2026-12-28T10:00:00+08:00"
}
```

### 2.2 Question

```jsonc
{
  "id": "q.accounting.202612.0001",
  "subject": "accounting",
  "kpIds": ["kp.accounting.inventory.measure"],   // ≥1，且必须都在 kp/ 里存在
  "type": "single",                    // single | multiple | judge
  "stem": "……",
  "options": [                          // judge 时固定 ["正确","错误"]；single/multiple 时 2..6 项
    { "key": "A", "text": "……" },
    { "key": "B", "text": "……" }
  ],
  "answer": ["B"],                      // 字符串数组；single 恰 1 个，multiple ≥1，judge 1 个
  "explanation": "……解析（结论 + 依据 + 易错点）……",
  "difficulty": 3,                      // 1..5
  "expectedSeconds": 45,
  "examWeight": 0.8,                    // 0..1
  "examRefs": ["2025-CPA-会计-单选-3"], // 真题引用，可空
  "sources": [
    { "sourceId": "src.cpa-2026-accounting-textbook", "locator": "第3章 例3-4" }
  ],
  "confidence": { "score": 0.86, "dims": { "…": 0.8 }, "level": "verified", "computedAt": "2026-12-28T10:00:00+08:00" },
  "status": "published",                // published | review | draft
  "tags": ["存货跌价"],
  "createdAt": "2026-12-28T10:00:00+08:00",
  "updatedAt": "2026-12-28T10:00:00+08:00"
}
```

**id 规则（永不复用）**：
- KP：`kp.<subject>.<slug>`（slug 小写字母数字点，稳定不变；同义改写不改 id）
- 题目：`q.<subject>.<YYYYMM>.<4位序号>`（创建月份 + 该月递增序号；发布后不可改 id）
- 来源：`src.<机构简写>-<年份或版本>-<类型>`；同一来源只一个 sourceId

### 2.3 其他文件

```jsonc
// search/synonyms.json —— 近义词（搜索扩展）
{
  "version": 1,
  "map": { "存货": ["库存商品", "存货跌价准备"], "资产减值": ["减值损失", "可收回金额"] }
}

// sources/sources.json —— 来源台账
{
  "sources": [
    {
      "id": "src.cpa-2026-accounting-textbook",
      "title": "2026年注册会计师全国统一考试辅导教材·会计",
      "publisher": "中国注册会计师协会",
      "kind": "textbook",           // official | textbook | cpa-material | third-party | other
      "tier": "textbook",           // 与 confidence.sourceTier 对应
      "publishedAt": "2026-03-01",
      "url": "https://…",           // 可空
      "accessedAt": "2026-12-20",
      "note": "…"
    }
  ]
}

// monitor/queue.json —— 监测台账（DSH 写入）
{
  "lastRunAt": "2026-12-28T10:00:00+08:00",
  "nextDueAt": "2027-01-28T10:00:00+08:00",
  "items": [
    { "id": "mon.2026-12", "sourceId": "src.mof-kjsi", "url": "https://…",
      "title": "……", "discoveredAt": "…", "status": "processed",   // pending | processed | skipped
      "changeSummary": "……", "affectedKpIds": ["…"] }
  ]
}
```

---

## 3. 置信度与入队资格（与 03 §7 对齐）

- `confidence` 由 `computeConfidence()`（03 §7）生成，写入内容 JSON 仅为**快照**；校验脚本会重算比对，不一致则校验失败。
- **入队资格** = `status === 'published' && confidence.score >= 0.65`（I-11）。不满足的题**不入自动题库**，但可被搜索/学科页当学习材料；`status` 为 `review`/`draft` 的题库外内容不对外展示（只在内容仓库里）。
- 题目若 `sources` 为空或 `explanation` 为空 → 校验失败（不得发布）。

---

## 4. 校验与构建脚本（`scripts/`，由 content-pipeline 交付）

| 脚本 | 命令 | 行为 |
|---|---|---|
| 校验 | `node scripts/validate-content.mjs` | 读全库 → 跑 zod（从 `packages/contracts` 导入 `QuestionSchema`/`KnowledgePointSchema`）→ 检查：id 唯一与格式、kpIds 存在、answer 合法、options 唯一 key、difficulty 1..5、examWeight 0..1、sources 引用存在、confidence 重算一致、`status=published` 的题 `confidence>=0.65`（不满足打印警告而非失败，因 D11 允许低置信题作材料；但 `queueEligible=false` 字段由前端计算）→ 退出码 0/1 |
| manifest | `node scripts/build-manifest.mjs` | 扫描所有内容文件（排除 `manifest.json`）→ 计算每文件 sha256 + bytes → 按 path 排序 → revision = sha256(路径+哈希拼接串)（规范在脚本注释里写死）→ 写 `manifest.json` |
| 去重 | `node scripts/check-duplicates.mjs` | 题干归一化（去空白标点）后相似度 simhash/Jaccard ≥ 0.9 的题对 → 输出报告（不自动删；由人/agent 决定） |
| 覆盖度 | `node scripts/coverage-report.mjs` | 每个 chapter 的 kp 数、题库量、有题 KP 占比 → 输出 `reports/coverage.md` |

**校验通过** 是 PR/提交的硬门槛；`build-manifest` 必须在 `validate` 通过后跑。

---

## 5. 素材来源与合规约束（D12）

允许来源：
1. **官方/权威**：财政部会计司、中注协、国家税务总局、证监会等官方发布（一级）。
2. **高校专业课教材**（公开出版、用于学习引用；只做**摘要 + 引注**，不整段复制）。
3. **权威三方向第三方教辅**（如 CPA 官方教材配套辅导；只做摘要 + 引注，不改写成「他人原创」）。

硬规则：
- 每条 KP / 题的 `sources` 必填，`locator` 写到章节/例题级；无来源不入库。
- **禁止**：整页/整章原文搬运、OCR 后原样入库、去水印搬运图片、把付费内容原文件放进公开仓库。
- 题目/解析用**改写**：题干自撰或改写（保留考点与答案事实），解析 LLM 草稿 + 真题/教材对照后人工（DSH agent）复核，低置信标 `status: 'review'`。
- 图片：不引用受版权保护的图；必要图表用 `table`/`formula` 块重绘。
- 来源站点访问遵守 robots 与频率限制（≥ 3s 间隔、单站点单次 ≤ 20 请求）；**先查官方站点的公开目录/公告/PDF**。

---

## 6. DSH 同步与月度监测流程

DSH 在本机以 agent 身份工作，**只写内容仓库工作副本 + monitor/ + 报告**，永不直连数据库/API 运行时（D13）。

### 6.1 触发

- 月度：`monitor/queue.json.nextDueAt` 到期后的首次人工会话（或 DSH schedule，可选）。
- 触发词（供用户/编排使用）：「执行内容月度同步」「跑一次内容监测」。

### 6.2 步骤（写进 `prompts/content-monthly-sync.md`，content-pipeline 交付）

```
S1 读 monitor/queue.json（lastRunAt / nextDueAt / pending items）
S2 若 today < nextDueAt 且无 pending → 输出「未到周期」并退出（不做无谓抓取）
S3 对 4 个权威源（会计司/中注协/国税总局/证监会）执行「新公告/新大纲/新政策」检索（web_search）
   → 逐条取正文（web_fetch）→ 判断是否影响现有 KP/题目 → 写 monitor/queue.json 新条目
S4 对受影响条目：更新 KP 卡（blocks/来源/日期）或题目（explanation/answer/来源/日期）
   → 重新 computeConfidence → 更新 status
S5 跑 node scripts/validate-content.mjs && node scripts/build-manifest.mjs
S6 更新 monitor/changelog.md、monitor/queue.json.lastRunAt/nextDueAt(+30d)
S7 git commit（branch: content/<YYYY-MM>）+ 汇总 3–5 条要点给用户（不自动 push 到 main）
```

- 抓取与写入的边界：只改 `kp/`、`questions/`、`monitor/`、`sources/`；不得改 `docs/`、`apps/`、`packages/`（那是别的角色范围）。
- DSH 的工具权限：`workspace-write` + 工作目录限定为内容仓库工作副本（如 `F:\Workspace\Projects\Dev\accounting-site-content\`），不碰 `accounting-site/` 源码（除只读校验脚本外）。
- 月度周期：`nextDueAt = lastRunAt + 30d`（D12）。

### 6.3 首期建库（bootstrap，一次性的大任务）

- 范围：先会计学主线（≥ 8 章、≥ 120 KP、≥ 600 题）；税法/经济法/战略与风控各 ≥ 40 KP、≥ 150 题；综合素质 ≥ 40 KP（无题）。
- 产出：内容仓库初版 + `reports/coverage.md` + 置信度分布报告。
- 归属：content-pipeline 独占（见 06）。

---

## 7. 搜索索引（客户端）

- 搜索在**前端**完成（无后端全文检索）：加载 `manifest` 后按需拉取 KP 标题/摘要与题库题干，构建内存倒排（或简单 includes + 分数排序）：命中权重 `title > tags > summary/stem > explanation`。
- 近义词扩展：读 `search/synonyms.json`，查询词先查同义词表再一起搜。
- 每次搜索（提交时）`POST /api/search/log { query }`；「近日重复搜索」从服务端读（02 §3.5）。
- 搜索命中不能进每日自动队列（除用户主动「加入今日」→ `/api/queue/add origin:'search'`）。

---

## 8. 测试与验收（content-pipeline 交付）

| 项 | 标准 |
|---|---|
| 校验脚本 | 对 3 个「坏样本」（缺 sources / confidence 错 / kpId 不存在）各报 1 条错误且退出码 1 |
| manifest | 两次构建同内容 → revision 相同；改 1 字节 → revision 变化 |
| 首期内容 | 达到 §6.3 的数量下限；coverage 报告无「有 KP 无题」主线缺块 |
| 监测 | 模拟一次月度同步（用本地 fixture 页面）走完 S1–S7；抓取频率遵守 ≥3s |
| schema 一致 | 内容 JSON 用 `packages/contracts` 的 zod 校验通过（单一类型来源） |

---

## 9. 内容仓库与站点仓库的耦合点

- 站点仓库不 vendor 内容（不复制 JSON 进源码仓），运行时从内容仓库的 raw/CDN 地址读取（`apps/web/src/lib/content.ts` 的 `CONTENT_BASE_URL`，可由 `VITE_CONTENT_BASE_URL` 覆盖）。
- 本地开发：`CONTENT_BASE_URL` 可指向 `http://localhost:8788`（`npx serve content-repo` 或 `python -m http.server` 皆可）。
- `CONTENT_BASE_URL` 默认值写死在 `apps/web/.env.example`，由 T01 决定实际地址（raw.githubusercontent.com 或 Cloudflare Pages 构建的内容站）；**T01 必须在 00-交接文档填上最终 URL**。
