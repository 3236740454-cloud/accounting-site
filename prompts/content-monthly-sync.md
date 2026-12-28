# 内容月度同步（Content Monthly Sync）

> 适用对象：DSH Agent（内容维护流水线）。触发词：「执行内容月度同步」「跑一次内容监测」；或 `monitor/queue.json.nextDueAt` 到期后的首次会话。
> 内容仓库：`F:/Workspace/Projects/Dev/accounting-site-content`（可移植：`<repo>/../accounting-site-content`，或环境变量 `CONTENT_ROOT`）。
> 源码仓库：`F:/Workspace/Projects/Dev/accounting-site`（只读；**不得修改**）。
> 契约依据：`docs/04-内容与DSH同步契约.md` §1–§3、§6.2；`docs/07-验收清单.md` F 块、K 块。

## 0. 边界（硬约束）

1. **只写内容仓库**：`kp/`、`questions/`、`monitor/`、`sources/`、`search/`、`subjects/`、`subjects.json`、`manifest.json`、`CHANGELOG.md`、`README.md`、`reports/`。
2. **不改 accounting-site 源码**：`docs/**`、`apps/**`、`packages/**`、`scripts/**`、`prompts/**`、根配置文件一律不碰；发现契约缺口只记录「契约变更单」，不自行修改 `packages/contracts`。
3. **抓取频率**：同一站点相邻请求间隔 **≥ 3 秒**；单站点单次同步 **≤ 20 个请求**；不并发抓取。
4. **节奏**：每 **30 天** 一次（`nextDueAt = lastRunAt + 30 天`）；**未到周期且无 pending 条目时直接退出，不抓取、不写任何文件**。
5. 不 `git add/commit/push`；如需提交，仅在汇总里给出建议命令（分支 `content/<YYYY-MM>`，不自动 push main）。
6. 不改动用户未要求的内容；监测同步对受影响 KP/题目只做「影响登记 + 复核建议」，除非另有明确指示才改正文。
7. 所有来源、证据、日期可追溯；不编造新公告/新大纲；未能确认的内容写入 `pending` 而不是 `processed`。

## 1. 输入

- 内容仓库 `monitor/queue.json`：`{ lastRunAt, nextDueAt, items[] }`。
- 内容仓库 `sources/sources.json`：来源台账（`id`、`name`、`url`、`tier` 等）。
- 当前日期 `today`（ISO 日期；测试时可用 `--now` 固定）。
- 可选的本地 fixture（无真实网络时回放）：`scripts/fixtures/monthly-sync-<YYYY-MM>.json`。

## 2. 流程（S1–S7）

### S1 — 读取监测队列
- 读 `monitor/queue.json`：`lastRunAt`、`nextDueAt`、`items[]`（含 `pending` 条目）。
- 记录本次运行时间 `runAt`（ISO，UTC）与月份 `YYYY-MM`。

### S2 — 周期判断
- 若 `nextDueAt` 非空且 `today < nextDueAt` 且**不存在 `pending` 条目**：
  - 输出「未到周期：now=… < nextDueAt=…」，**直接结束**（不抓取、不写 queue、不追加 changelog）。
- 否则继续：到期（`today ≥ nextDueAt`）、`nextDueAt` 为空（首次运行）、或存在 `pending` 条目。

### S3 — 抓取与研判（4 个权威源）
对以下来源各检索一次「新公告 / 新大纲 / 新政策」（每站点单次 ≤ 20 请求、相邻请求间隔 ≥ 3 秒）：
- 财政部会计司（`src.mof-2026-kjsi`）—— 企业会计准则、解释、实施问答、报表格式
- 中国注册会计师协会（`src.cicpa-2026-announcement`）—— 考试大纲、报名/考试政策
- 国家税务总局（`src.chinatax-2026-announcement`）—— 增值税、企业所得税等税收政策
- 中国证监会（`src.csrc-2026-announcement`）—— 信息披露、上市公司治理

对每条新内容：
1. 取正文（标题、发布日期、要点）；
2. 对照现有 KP 与题目，判断是否影响（`affects`）；
3. 在 `queue.items` 追加条目，字段严格按契约：

```json
{
  "id": "mon.<YYYY-MM>",
  "sourceId": "src.<机构>-<年份>-<类型>",
  "url": "https://…",
  "title": "…",
  "discoveredAt": "<本次运行 ISO 时间>",
  "status": "processed | skipped | pending",
  "changeSummary": "…",
  "affectedKpIds": ["kp.<subject>.<slug>"]
}
```
- `id` 唯一：同月多条依次 `mon.<YYYY-MM>`、`mon.<YYYY-MM>-2`、`mon.<YYYY-MM>-3`…
- `sourceId` 必须存在于 `sources/sources.json`；`affectedKpIds` 必须全部存在于当前 `kp/`（不存在的不要写入，可在 `changeSummary` 说明）。
- 判定规则：
  - 影响现有 KP/题目 → `processed`（若仅部分确认可先 `pending`，复核后改）；
  - 仅程序性/无实质影响 → `skipped`；
  - 需要后续人工复核但尚未结论 → `pending`。
- **本地 fixture 回放**（测试或无网络时）：`scripts/monthly-sync.mjs --fixture <fixture.json> --now <ISO> [--fast]` 按本节规则回放 fixture 的 `sites[].requests[]`，无需真实网络；`--fast` 仅测试用，跳过 3s 等待并在记录中注明。

### S4 — 受影响条目处理
- 对 `affectedKpIds` 中的 KP：优先处理 `status=pending` 与本次新产生的影响条目。
- 默认只做「登记 + 复核建议」：在 `changeSummary` 写清「受影响 KP、建议复核方向」，**不改** `kp/` 与 `questions/` 正文；如确需更新正文，另开任务并走 `validate-content` → `build-manifest` 全流程。
- 既有 `pending` 条目本轮复核后可改 `processed` 或保持 `pending`，并补充说明。

### S5 — 校验与 manifest（写回前）
在源码仓库根目录运行（不 `npm install`）：

```bash
node scripts/validate-content.mjs
node scripts/build-manifest.mjs
```

- `validate-content` 必须 **0 错误**（否则停止写入、退出码 1，修复后重跑）；`build-manifest` 生成 `manifest.json`（sha256、files、counts、`revision: sha256:…`）。
- 未通过前不写 `queue.json` / `changelog.md`。

### S6 — 写回与记录
1. 更新 `monitor/queue.json`：`lastRunAt=runAt`、`nextDueAt=runAt + 30 天`、`items` 合并本次新条目与更新后的旧条目（保持 schema 键序 `lastRunAt, nextDueAt, items`；每条目键序 `id, sourceId, url, title, discoveredAt, status, changeSummary, affectedKpIds`）。
2. 追加 `monitor/changelog.md`：日期、运行模式/命令、回放或抓取的站点与请求数、每请求间隔（≥3s）与单站点上限、新增条目（`id` + `status`）、受影响 KP 与处理方式、校验结果与 revision。
3. 如更新了 KP/题目/来源等文件，同步更新 `subjects/<id>/index.json`、`search/synonyms.json`、`sources/sources.json` 中受影响部分。
4. 再次运行 `node scripts/validate-content.mjs` 与 `node scripts/build-manifest.mjs`，记录最终 revision。

### S7 — 提交（人工）与汇报
- 建议提交命令（脚本/Agent 不执行）：

```bash
cd <内容仓库>
git checkout -b content/<YYYY-MM>
git add -A
git commit -m "chore(content): 月度同步 <YYYY-MM>"
```

- 输出 3–5 条要点：本次到期依据；站点/请求数与抓取节奏；新增监测条目（processed/skipped/pending 数量）与受影响 KP；校验结果与 revision；下次到期日 `nextDueAt`；待办与契约变更单。

## 3. 验收对照（docs/07-验收清单 K 块）

- [ ] `prompts/content-monthly-sync.md` 含 S1–S7、边界、≥3s 且单站点 ≤20 请求、+30 天节奏、未到周期直接退出不抓取。
- [ ] 用本地 fixture 走完 S1–S7（`scripts/monthly-sync.mjs --fixture … --now 2026-12-28T00:00:00Z`），`monitor/queue.json` 的 `lastRunAt`、`nextDueAt`（+30d）、`items` 更新，`monitor/changelog.md` 有运行记录。
- [ ] 未到周期再运行：直接输出「未到周期」并退出（退出码 0），不抓取、不写文件。
- [ ] 运行后 `validate-content` 0 错误、`build-manifest` 通过。
