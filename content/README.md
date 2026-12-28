# accounting-site-content

CPA 会计学习网站的内容仓库（公开），与源码仓库 `accounting-site` 分离。站点侧只读；写入方只有 content-pipeline（DSH / 脚本）。

## 目录

```
manifest.json                       唯一入口：revision + 文件清单 + 计数
subjects.json                       一级学科列表（5 个）
subjects/<subjectId>/index.json     该学科二级结构（章节树）
kp/<subjectId>/<kpId>.json          知识点卡（一卡一文件）
questions/<subjectId>/<YYYY-MM>.json 题目月度分片（每片 ≤ 300 题）
search/synonyms.json                近义词表（搜索用）
sources/sources.json                来源台账
monitor/queue.json                  月度监测待办/已办
monitor/changelog.md                监测变更记录（人读）
reports/coverage.md                 覆盖度报告（不计入 manifest）
reports/confidence.md               置信度分布报告（不计入 manifest）
reports/duplicates.md               重复检测报告（不计入 manifest）
CHANGELOG.md                        内容版本记录
README.md                           本文件
```

## 约定

- 文件编码 UTF-8；JSON 2 空格缩进；键顺序由脚本规范化。
- **ID 规则**
  - 知识点：`kp.<subject>.<slug>`（slug 仅小写字母、数字与点）
  - 题目：`q.<subject>.<YYYYMM>.<4 位序号>`（全局唯一）
  - 来源：`src.<机构>-<年份>-<类型>`
  - 监测条目：`mon.<YYYY-MM>`（同月多条时追加 `-2`、`-3`…）
- **题目分片**：按月份分片，每片 ≤ 300 题；会计 600 题分为 `2026-11`（300）与 `2026-12`（300），其余学科在 `2026-12`。
- **confidence**：按 `docs/03-算法契约.md` §7 公式由 `sources` + `examRefs` 推导并重算比对：
  `score = 0.35·sourceLevel + 0.25·examCorroboration + 0.20·timeliness + 0.20·crossSource`，
  `sourceLevel` 取 `official=1.0 / textbook=0.9 / cpa-material=0.8 / third-party=0.6 / other=0.3`，
  `examCorroboration = min(1, examRefs/2)`，`timeliness` 按 `sourceDate` 距 `computedAt` 的天数（≤180 天 1.0 / ≤365 天 0.85 / ≤730 天 0.65 / 其余 0.4），
  `crossSource = min(1, 0.4 + 0.3·(distinctSources−1))`；等级 `verified ≥0.8`、`review ≥0.65`、`draft <0.65`。
- **入队资格**：`status === 'published' && confidence.score >= 0.65`（题库外材料可被搜索/学科页展示）。
- **首期规模**：accounting 14 章 / 126 KP / 600 题；tax 40 KP / 159 题；law 40 KP / 150 题；strategy-risk 40 KP / 150 题；comprehensive 40 KP / 0 题（system，不入自动题库）。合计 5 学科 / 286 KP / 1059 题。
- **revision**：`manifest.json` 中除自身外所有内容文件（排除 `.git`、`node_modules`、`reports/`）按 `path` 排序，拼接 `${path}\n${sha256}\n` 后取 sha256，前缀 `sha256:`。相同内容两次构建结果相同（`builtAt` 默认固定为 `2026-12-28T10:00:00+08:00`，可用 `--built-at` 覆盖）。

## 校验与构建脚本

脚本位于源码仓库 `accounting-site/scripts/`，在该仓库根目录运行（默认内容仓库路径为 `../accounting-site-content`，可用 `--root` 指定）：

```bash
# 校验（zod schema、ID 唯一与格式、kpIds、answer、sources、confidence 重算等；0 错误退出 0，否则 1）
node scripts/validate-content.mjs [--root <内容仓库目录>] [--json]

# 生成 manifest.json（sha256、files、counts、revision；--check 只比对不写入）
node scripts/build-manifest.mjs [--root <内容仓库目录>] [--built-at <ISO>] [--check]

# 重复检测（题干相似度 ≥0.9 的题对、选项集合完全相同的题对、重复 ID）→ reports/duplicates.md
node scripts/check-duplicates.mjs [--root <内容仓库目录>]

# 覆盖度与置信度报告 → reports/coverage.md、reports/confidence.md
node scripts/coverage-report.mjs [--root <内容仓库目录>]

# 由脚本种子（scripts/seed/**）重新组装内容文件（不写 manifest；已存在的 monitor/queue.json 默认保留）
node scripts/build-content.mjs [--root <内容仓库目录>] [--subjects accounting,tax]
```

校验通过后再跑 `build-manifest`；`reports/` 不参与 manifest。

## 月度同步

- 触发词：「执行内容月度同步」「跑一次内容监测」；`monitor/queue.json.nextDueAt` 到期后的首次会话执行。
- 完整流程（S1–S7）见源码仓库 `prompts/content-monthly-sync.md`。
- 本地 fixture 回放（不发真实网络请求）：

```bash
node scripts/monthly-sync.mjs --fixture scripts/fixtures/monthly-sync-2026-12.json --now 2026-12-28T00:00:00Z [--fast] [--root <内容仓库目录>]
```

`--fast` 仅测试用：跳过真实 ≥3s 间隔等待并在记录中注明；正式记录用不带 `--fast` 的运行。未到周期（`today < nextDueAt` 且无 pending 条目）时直接退出，不抓取、不写任何文件。
