# 内容监测变更记录

本文件由月度同步（`prompts/content-monthly-sync.md`、`scripts/monthly-sync.mjs`）追加写入，人读。监测台账见 `monitor/queue.json`。

## 2026-12-28 · 首期建库（bootstrap）

- T04 内容仓库初版完成：5 学科 / 286 KP / 1059 题；`monitor/queue.json` 初始化为空台账（`lastRunAt=null`、`nextDueAt=null`、`items=[]`），待首次月度同步（T09 fixture 回放）写入运行记录。

## 2026-12-28T00:00:00.000Z · 月度同步 2026-12（fixture 本地回放）

- 触发命令：`node scripts/monthly-sync.mjs --fixture scripts/fixtures/monthly-sync-2026-12.json --now 2026-12-28T00:00:00Z`（内容仓库 `F:/Workspace/Projects/Dev/accounting-site-content`）
- 周期：lastRunAt=2026-12-28T00:00:00.000Z → nextDueAt=2027-01-27T00:00:00.000Z（+30 天）；模式：真实间隔等待 3000ms/请求
- 回放站点（fixture `F:/Workspace/Projects/Dev/accounting-site/scripts/fixtures/monthly-sync-2026-12.json`，无真实网络请求；单站点上限 20 请求）：
  - www.mof.gov.cn [src.mof-2026-kjsi]：请求 2 个，累计 waitMs=6000，processed 2 / skipped 0
  - www.cicpa.org.cn [src.cicpa-2026-announcement]：请求 2 个，累计 waitMs=6000，processed 2 / skipped 0
  - www.chinatax.gov.cn [src.chinatax-2026-announcement]：请求 2 个，累计 waitMs=6000，processed 1 / skipped 1
  - www.csrc.gov.cn [src.csrc-2026-announcement]：请求 1 个，累计 waitMs=3000，processed 1 / skipped 0
- 新增监测条目 7 条：
  - `mon.2026-12` [processed] 关于 2026 年度企业财务报表格式有关事项的通知（fixture 回放） — affectedKpIds: `kp.accounting.fs.incomestatement`
  - `mon.2026-12-2` [processed] 企业会计准则解释实施问答：所得税会计处理若干问题（fixture 回放） — affectedKpIds: `kp.accounting.incometax.taxbasis`、`kp.accounting.incometax.deferredasset`
  - `mon.2026-12-3` [processed] 2027 年注册会计师全国统一考试大纲·会计（fixture 回放） — affectedKpIds: `kp.accounting.financialassets.fvtpl`、`kp.accounting.impairment.indicators`
  - `mon.2026-12-4` [processed] 2027 年注册会计师全国统一考试大纲·税法（fixture 回放） — affectedKpIds: `kp.tax.vat.rate`、`kp.tax.vat.input`
  - `mon.2026-12-5` [processed] 关于增值税若干征管事项的公告（fixture 回放） — affectedKpIds: `kp.tax.vat.scope`
  - `mon.2026-12-6` [skipped] 关于开展 2026 年度企业所得税汇算清缴工作的通知（fixture 回放） — affectedKpIds: （无）
  - `mon.2026-12-7` [processed] 上市公司信息披露规则修订说明（fixture 回放） — affectedKpIds: `kp.law.company.directors`、`kp.law.company.governance`
- 受影响 KP 处理：仅登记（changeSummary + affectedKpIds 写入 queue.json），未修改 kp/ 与 questions/ 内容文件；待后续内容更新时复核。受影响 KP：`kp.accounting.financialassets.fvtpl`、`kp.accounting.fs.incomestatement`、`kp.accounting.impairment.indicators`、`kp.accounting.incometax.deferredasset`、`kp.accounting.incometax.taxbasis`、`kp.law.company.directors`、`kp.law.company.governance`、`kp.tax.vat.input`、`kp.tax.vat.rate`、`kp.tax.vat.scope`。
- 写入前校验：validate-content 0 错误（✓ validate-content: 0 错误）；写入前 revision sha256:592b41cf89d5af50d84e530f0488b864fd7f8c3ce0fe94ff293cfc1ba729c078。
- 写入后校验：validate-content 0 错误；queue 写入后 revision sha256:5b3f128ac9e8aca741c9d8c0ee98db1bd20914296de2a302998abadbf15622a9。
- S7 要点 1：回放 4 个站点 / 7 个请求（每请求 waitMs=3000，累计 21000ms，单站点 ≤20 请求）。
- S7 要点 2：新增监测条目 7 条（processed 6、skipped 1），涉及受影响 KP 10 个。
- S7 要点 3：S4 仅登记受影响 KP，未修改 kp/ 与 questions/ 内容；validate 0 错误，revision=sha256:5b3f128ac9e8aca741c9d8c0ee98db1bd20914296de2a302998abadbf15622a9。
- S7 要点 4：queue 已更新：lastRunAt=2026-12-28T00:00:00.000Z、nextDueAt=2027-01-27T00:00:00.000Z（+30 天）；到期前再运行将直接输出「未到周期」并退出，不抓取。
- S7 要点 5：S7 git 提交由人工执行（脚本未 add/commit/push）：建议在内容仓库执行 git checkout -b content/2026-12；git add -A；git commit -m "chore(content): 月度同步 2026-12（fixture 模拟）"
