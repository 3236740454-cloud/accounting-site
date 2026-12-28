# CHANGELOG

本文件记录内容仓库的版本化变更（人读）。监测类变更另见 `monitor/changelog.md`。

## v0.1.0 — 2026-12-28（首期建库 / T04）

- 新建内容仓库结构：`manifest.json`、`subjects.json`、`subjects/<subjectId>/index.json`、`kp/<subject>/<kpId>.json`、`questions/<subject>/<YYYY-MM>.json`、`search/synonyms.json`、`sources/sources.json`、`monitor/queue.json`、`monitor/changelog.md`、`reports/*`。
- 首期内容（按 `docs/04-内容与DSH同步契约.md` §6.3 下限）：
  - accounting：14 章 / 126 KP / 600 题（分片 `2026-11` 300 题、`2026-12` 300 题）
  - tax：10 章 / 40 KP / 159 题（`2026-12`）
  - law：10 章 / 40 KP / 150 题（`2026-12`）
  - strategy-risk：8 章 / 40 KP / 150 题（`2026-12`）
  - comprehensive：8 章 / 40 KP / 0 题（system，不产出题目）
  - 合计 5 学科 / 286 KP / 1059 题。
- 来源台账 18 条（`src.cpa-*`、`src.mof-*`、`src.npc-*`、`src.chinatax-*`、`src.csrc-*`、`src.cicpa-*`）；全部 KP 与题目均带 sources（locator 精确到章/考点/例题级）与 confidence 快照（按 03 §7 公式计算，`status=published`，`score≥0.65`）。
- 脚本：`validate-content`、`build-manifest`、`check-duplicates`、`coverage-report`、`build-content`（源码仓库 `scripts/`）。
- 校验结果：`validate-content` 0 错误；`check-duplicates` 题干相似度 ≥0.9 题对 0、重复 ID 0、选项集合完全相同题对 43（均为判断题固定「正确/错误」选项或选择题四个选项的排列差异，已人工确认非换皮）；`coverage-report` 首期下限全部达标、无「有 KP 无题」缺口。
- manifest：303 个内容文件（不含 `manifest.json` 自身与 `reports/`）；`revision` 以 `manifest.json` 为准（本文件每次修订后都会重建 manifest）。`builtAt` 固定为 `2026-12-28T10:00:00+08:00` 保证同内容可复现。

## v0.1.1 — 2026-12-28（月度同步 / T09）

- 新增 `prompts/content-monthly-sync.md`（源码仓库）：S1–S7 月度同步 SOP、边界（只写内容仓库）、抓取频率 ≥3s 且单站点 ≤20 请求、每 30 天节奏、未到周期直接退出不抓取。
- 新增 `scripts/monthly-sync.mjs` 与 `scripts/fixtures/monthly-sync-2026-12.json`：本地 fixture 回放 4 个权威源（财政部会计司 / 中注协 / 国家税务总局 / 证监会）共 7 个请求，无真实网络。
- 实跑（`--now 2026-12-28T00:00:00Z`，真实间隔等待 3000ms/请求，累计 21000ms）：`monitor/queue.json` 写入 `lastRunAt=2026-12-28T00:00:00.000Z`、`nextDueAt=2027-01-27T00:00:00.000Z`（+30 天）、`items` 7 条（`mon.2026-12` … `mon.2026-12-7`：processed 6、skipped 1），受影响 KP 10 个仅登记（未改 `kp/`、`questions/`）；`monitor/changelog.md` 追加本次运行记录。
- 未到周期复跑（`--now 2026-12-29T00:00:00Z`）：输出「未到周期」直接退出（exit 0），`queue.json` / `changelog.md` 哈希不变。
- 同步后 `validate-content` 0 错误、`build-manifest` 通过。

## v0.2.0 — 2026-12-28（基础会计学轨道 / 会计学三视图）

- 新增基础会计学轨道：`scripts/seed/accounting/basic/bch01…bch11`（11 章 / 62 KP / 643 题），`track:'basic'`；会计学合计 25 章 / 188 KP / 1243 题（全库 5 学科 / 348 KP / 1702 题）。
- 基础章 `bch01-overview` → `mergeInto: ch01-overview`、`bch10-statements` → `mergeInto: ch13-financial-statements`；15 个基础 KP 带 `canonicalId` 指向 CPA KP（综合全集隐藏重复基础 KP，保留 CPA 说法）。
- 基础 KP 新增 `aliases` / `examVariants` / `examples` / `relations` / `quotes` 深化字段（全部 published，confidence 0.66 review）；来源新增 `src.textbook-basic-accounting`（高校《基础会计学》教材通用体系，tier textbook，2026-08-01）。
- 题量分片：会计学 `2026-11` 300 / `2026-12` 300 / `2027-01` 300 / `2027-02` 300 / `2027-03` 43（build-content 分片按 300 一档顺延到后续月份）。
- `search/synonyms.json` 扩至 67 条（基础会计词条：会计要素、会计等式、借贷记账法、会计凭证、会计账簿、错账更正、财产清查、账务处理程序、财务报表、会计档案等）。
- `scripts/build-content.mjs`：支持 `track` / `canonicalId` / `mergeInto` 透传、基础章 `order`、`BASIC_ACCOUNTING_SOURCES`；全量构建时合并既有 `sources.json` 的非台账条目（修复 sources 被覆盖丢失）。
- manifest 369 文件；`validate-content` 发布目录 0 错（剩余为旧 staging/outline 待整合项）。
