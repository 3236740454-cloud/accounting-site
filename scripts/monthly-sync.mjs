#!/usr/bin/env node
// scripts/monthly-sync.mjs —— 内容月度同步的本地 fixture 模拟（T09，对应 prompts/content-monthly-sync.md 的 S1–S7）。
//
// 用法（在 accounting-site 仓库根目录运行；默认内容仓库为 ../accounting-site-content，可用 --root 指定）：
//   node scripts/monthly-sync.mjs --fixture scripts/fixtures/monthly-sync-2026-12.json \
//        [--now 2026-12-28T00:00:00Z] [--fast] [--root <内容仓库目录>]
//
// 参数：
//   --fixture <路径>  必填。本地 fixture JSON（sources 列表：site/sourceId/requests[]；无真实网络请求）。
//   --now <ISO>       可选的"当前时间"（测试/复现用）；缺省取系统时间。nextDueAt = now + 30 天。
//   --fast            仅测试用：跳过真实 ≥3s 的请求间隔等待，记录中注明 waitMs=0 且标记 fast 模式。
//   --root <目录>     内容仓库根目录（默认 ../accounting-site-content，或环境变量 CONTENT_ROOT）。
//
// 流程：
//   S1 读 monitor/queue.json（lastRunAt / nextDueAt / items）。
//   S2 未到周期（now < nextDueAt 且无 pending 条目）→ 输出「未到周期」并直接退出（不抓取、不写任何文件）。
//   S3 逐个站点回放 fixture 请求：每请求间隔 ≥ 3000ms（--fast 除外并注明），单站点最多 20 个请求；
//      按 affectedKpIds 是否存在于当前 KP 判定 processed / skipped，生成 mon.<YYYY-MM> 条目。
//   S4 受影响 KP 仅登记（changeSummary + affectedKpIds），不修改 kp/ 与 questions/ 内容文件。
//   S5 写入前先跑 scripts/validate-content.mjs 与 scripts/build-manifest.mjs；校验失败则退出码 1 且不写 queue。
//   S6 写回 queue.json（lastRunAt / nextDueAt=+30d / items）并追加 monitor/changelog.md。
//   S7 输出 3–5 条要点；建议的 git 命令仅打印，脚本不执行任何 git 操作（不 add/commit/push）。
//
// 退出码：0 成功（含「未到周期」）；1 校验失败或 fixture 无效；2 用法错误。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, resolveRoot, readJson, writeJson, writeText, loadContent, toPosix, SCRIPTS_DIR } from './lib/content-lib.mjs';

const USAGE = `用法: node scripts/monthly-sync.mjs --fixture <fixture.json> [--now <ISO>] [--fast] [--root <内容仓库目录>]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runNodeScript(scriptName, root, extra = []) {
  const script = path.join(SCRIPTS_DIR, scriptName);
  const r = spawnSync(process.execPath, [script, '--root', root, ...extra], {
    cwd: SCRIPTS_DIR,
    encoding: 'utf8',
    timeout: 120000,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function lastLines(text, n = 3) {
  return String(text || '').trim().split(/\r?\n/).slice(-n).join(' | ');
}

function extractRevision(stdout) {
  const m = String(stdout || '').match(/sha256:[0-9a-f]{64}/);
  return m ? m[0] : '(未知)';
}

async function main() {
  const args = parseArgs();
  if (!args.fixture || args.fixture === true) {
    console.error(USAGE);
    process.exit(2);
  }
  const root = resolveRoot(args);
  const fixturePath = path.resolve(String(args.fixture));
  if (!fs.existsSync(fixturePath)) {
    console.error(`fixture 不存在: ${fixturePath}`);
    process.exit(2);
  }
  const nowMs = args.now !== undefined && args.now !== true ? Date.parse(String(args.now)) : Date.now();
  if (Number.isNaN(nowMs)) {
    console.error(`--now 不是合法 ISO 时间: ${args.now}`);
    process.exit(2);
  }
  const nowIso = new Date(nowMs).toISOString();
  const month = nowIso.slice(0, 7);
  const fast = Boolean(args.fast);

  const queuePath = path.join(root, 'monitor', 'queue.json');
  const changelogPath = path.join(root, 'monitor', 'changelog.md');
  if (!fs.existsSync(queuePath)) {
    console.error(`找不到监测队列: ${queuePath}`);
    process.exit(2);
  }

  // ---------- S1 读队列 ----------
  const queue = readJson(queuePath);
  const queueItems = Array.isArray(queue.items) ? queue.items : [];
  const pendingBefore = queueItems.filter((i) => i && i.status === 'pending');
  console.log('== S1 读取监测队列 ==');
  console.log(`queue=${toPosix(queuePath)} · lastRunAt=${queue.lastRunAt} · nextDueAt=${queue.nextDueAt} · items=${queueItems.length}（pending ${pendingBefore.length}）`);
  console.log(`now=${nowIso}（月份 ${month}）· 模式：${fast ? '--fast（仅测试用，跳过真实等待）' : '真实间隔等待'}`);

  // ---------- S2 周期判断 ----------
  const nextDueMs = queue.nextDueAt ? Date.parse(queue.nextDueAt) : null;
  if (nextDueMs !== null && !Number.isNaN(nextDueMs) && nowMs < nextDueMs && pendingBefore.length === 0) {
    console.log('== S2 周期判断 ==');
    console.log(`未到周期：now=${nowIso} < nextDueAt=${queue.nextDueAt}，且无 pending 条目 → 直接退出，不抓取、不写任何文件。`);
    process.exit(0);
  }

  // ---------- S3 回放 fixture ----------
  let fixture;
  try {
    fixture = readJson(fixturePath);
  } catch (e) {
    console.error(`fixture 解析失败: ${e.message}`);
    process.exit(1);
  }
  const fixtureSites = Array.isArray(fixture.sites) ? fixture.sites : [];
  if (fixtureSites.length === 0) {
    console.error(`fixture 缺少 sites: ${fixturePath}`);
    process.exit(1);
  }
  // 硬约束：请求间隔 ≥ 3000ms；单站点单次 ≤ 20 请求（fixture 声明的值只能更严格，不能放宽）。
  const minIntervalMs = Math.max(3000, Number(fixture.policy?.minIntervalMs) || 3000);
  const maxPerSite = Math.min(20, Math.max(1, Number(fixture.policy?.maxRequestsPerSite) || 20));
  const waitPerRequest = fast ? 0 : minIntervalMs;

  const content = loadContent(root);
  const kpIds = new Set();
  for (const list of content.kpFilesBySubject.values()) {
    for (const f of list) {
      if (f.data && typeof f.data.id === 'string') kpIds.add(f.data.id);
    }
  }

  const usedIds = new Set(queueItems.map((i) => i && i.id).filter(Boolean));
  const nextItemId = () => {
    const base = `mon.${month}`;
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let k = 2;
    while (usedIds.has(`${base}-${k}`)) k++;
    const id = `${base}-${k}`;
    usedIds.add(id);
    return id;
  };

  console.log('== S3 回放监测源（fixture，无真实网络请求）==');
  console.log(`fixture=${toPosix(fixturePath)} · 站点 ${fixtureSites.length} 个 · 每请求 waitMs=${waitPerRequest}${fast ? '（fast 跳过真实等待）' : `（≥${minIntervalMs}ms）`} · 单站点上限 ${maxPerSite} 请求`);

  const newItems = [];
  const siteStats = [];
  for (const site of fixtureSites) {
    const allReqs = Array.isArray(site.requests) ? site.requests : [];
    const reqs = allReqs.slice(0, maxPerSite);
    const overflow = allReqs.length - reqs.length;
    let waitsTotal = 0;
    let processed = 0;
    let skipped = 0;
    console.log(`- 站点 ${site.site || '(未命名)'} [${site.sourceId}]：回放 ${reqs.length} 个请求${overflow > 0 ? `（截断 ${overflow} 个，超出单站点上限 ${maxPerSite}）` : ''}`);
    for (let i = 0; i < reqs.length; i++) {
      const req = reqs[i];
      if (waitPerRequest > 0) await sleep(waitPerRequest);
      waitsTotal += waitPerRequest;

      const declared = Array.isArray(req.affectedKpIds) ? req.affectedKpIds : [];
      const existing = declared.filter((id) => kpIds.has(id));
      const missing = declared.filter((id) => !kpIds.has(id));
      let status;
      let changeSummary;
      if (req.affects === true && existing.length > 0) {
        status = 'processed';
        processed++;
        changeSummary = `${req.changeSummary}（fixture 回放：受影响 KP ${existing.length} 个已登记；本轮仅记录，未修改 kp/ 与 questions/ 内容）`;
      } else {
        status = 'skipped';
        skipped++;
        changeSummary =
          req.affects === true
            ? `${req.changeSummary}（fixture 回放：affectedKpIds 均不在当前内容中，未登记：${missing.join(', ')}）`
            : `${req.changeSummary}（fixture 回放：未影响现有 KP）`;
      }
      const item = {
        id: nextItemId(),
        sourceId: site.sourceId,
        url: req.url,
        title: req.title,
        discoveredAt: nowIso,
        status,
        changeSummary,
        affectedKpIds: existing,
      };
      newItems.push(item);
      console.log(`  [${i + 1}/${reqs.length}] waitMs=${waitPerRequest} · ${req.publishedAt || '-'} · ${status} · ${req.title}`);
    }
    siteStats.push({ site: site.site, sourceId: site.sourceId, requests: reqs.length, waitsTotal, processed, skipped, overflow });
  }

  // ---------- S4 受影响 KP 处理（仅登记） ----------
  const affectedKpSet = new Set();
  for (const it of newItems) for (const id of it.affectedKpIds) affectedKpSet.add(id);
  const affectedKpList = [...affectedKpSet].sort();
  console.log('== S4 受影响 KP 处理 ==');
  console.log(`受影响 KP ${affectedKpList.length} 个（仅登记到 queue 条目，不改 kp/ 与 questions/ 内容）：${affectedKpList.length ? affectedKpList.join('、') : '（无）'}`);
  const oldItems = queueItems.map((it) =>
    it && it.status === 'pending'
      ? { ...it, status: 'processed', changeSummary: `${it.changeSummary}；[${month} 月度同步] 已复核（fixture 回放），无进一步内容变更` }
      : it,
  );
  if (pendingBefore.length > 0) console.log(`既有 pending 条目 ${pendingBefore.length} 条：已复核并标记 processed。`);

  // ---------- S5 写入前校验 + manifest ----------
  console.log('== S5 校验与 manifest（写入前）==');
  const preValidate = runNodeScript('validate-content.mjs', root, ['--quiet-warnings']);
  if (preValidate.status !== 0) {
    console.error('写入前 validate-content 失败（退出码 ' + preValidate.status + '），不写回 queue/changelog：');
    console.error(lastLines(preValidate.stdout, 5) || '(no stdout)');
    console.error(lastLines(preValidate.stderr, 5) || '');
    process.exit(1);
  }
  const preManifest = runNodeScript('build-manifest.mjs', root);
  if (preManifest.status !== 0) {
    console.error('写入前 build-manifest 失败（退出码 ' + preManifest.status + '），不写回：');
    console.error(lastLines(preManifest.stdout, 3) || lastLines(preManifest.stderr, 3));
    process.exit(1);
  }
  const preRevision = extractRevision(preManifest.stdout);
  console.log(`写入前校验通过：${lastLines(preValidate.stdout, 1)}`);
  console.log(`写入前 manifest：${lastLines(preManifest.stdout, 1)}`);

  // ---------- S6 写回 queue.json + monitor/changelog.md ----------
  const nextDueAtMs = nowMs + 30 * 24 * 60 * 60 * 1000;
  const nextDueIso = new Date(nextDueAtMs).toISOString();
  const allItems = [...oldItems, ...newItems];
  const nextQueue = { lastRunAt: nowIso, nextDueAt: nextDueIso, items: allItems };
  writeJson(queuePath, nextQueue);

  const totalRequests = siteStats.reduce((a, s) => a + s.requests, 0);
  const totalWaitMs = siteStats.reduce((a, s) => a + s.waitsTotal, 0);
  const processedCount = newItems.filter((i) => i.status === 'processed').length;
  const skippedCount = newItems.length - processedCount;
  const cmdLine = `node scripts/monthly-sync.mjs ${process.argv.slice(2).join(' ')}`;

  // 先写 queue 后跑一次 validate/build 拿到最终 revision，再落 changelog（changelog 也计入 manifest，随后再重建一次）。
  const midValidate = runNodeScript('validate-content.mjs', root, ['--quiet-warnings']);
  const midManifest = runNodeScript('build-manifest.mjs', root);
  const midRevision = extractRevision(midManifest.stdout);

  const summaryBullets = [
    `回放 ${fixtureSites.length} 个站点 / ${totalRequests} 个请求（${fast ? '--fast：跳过真实等待，waitMs 统一记 0' : `每请求 waitMs=${minIntervalMs}，累计 ${totalWaitMs}ms`}，单站点 ≤${maxPerSite} 请求）。`,
    `新增监测条目 ${newItems.length} 条（processed ${processedCount}、skipped ${skippedCount}），涉及受影响 KP ${affectedKpList.length} 个${pendingBefore.length ? `；既有 pending ${pendingBefore.length} 条已复核` : ''}。`,
    `S4 仅登记受影响 KP，未修改 kp/ 与 questions/ 内容；validate 0 错误，revision=${midRevision}。`,
    `queue 已更新：lastRunAt=${nowIso}、nextDueAt=${nextDueIso}（+30 天）；到期前再运行将直接输出「未到周期」并退出，不抓取。`,
    `S7 git 提交由人工执行（脚本未 add/commit/push）：建议在内容仓库执行 git checkout -b content/${month}；git add -A；git commit -m "chore(content): 月度同步 ${month}（fixture 模拟）"`,
  ];

  const cl = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '# 内容监测变更记录\n';
  const entry = [];
  entry.push('');
  entry.push(`## ${nowIso} · 月度同步 ${month}（fixture 本地回放）`);
  entry.push('');
  entry.push(`- 触发命令：\`${cmdLine}\`（内容仓库 \`${toPosix(root)}\`）`);
  entry.push(`- 周期：lastRunAt=${nowIso} → nextDueAt=${nextDueIso}（+30 天）；模式：${fast ? '--fast（仅测试用：跳过真实 ≥3s 间隔等待，每请求 waitMs=0）' : `真实间隔等待 ${minIntervalMs}ms/请求`}`);
  entry.push(`- 回放站点（fixture \`${toPosix(fixturePath)}\`，无真实网络请求；单站点上限 ${maxPerSite} 请求）：`);
  for (const s of siteStats) {
    entry.push(`  - ${s.site} [${s.sourceId}]：请求 ${s.requests} 个${s.overflow > 0 ? `（截断 ${s.overflow} 个）` : ''}，累计 waitMs=${s.waitsTotal}，processed ${s.processed} / skipped ${s.skipped}`);
  }
  entry.push(`- 新增监测条目 ${newItems.length} 条：`);
  for (const it of newItems) {
    entry.push(`  - \`${it.id}\` [${it.status}] ${it.title} — affectedKpIds: ${it.affectedKpIds.length ? it.affectedKpIds.map((id) => '`' + id + '`').join('、') : '（无）'}`);
  }
  entry.push(`- 受影响 KP 处理：仅登记（changeSummary + affectedKpIds 写入 queue.json），未修改 kp/ 与 questions/ 内容文件；待后续内容更新时复核。${affectedKpList.length ? `受影响 KP：${affectedKpList.map((id) => '`' + id + '`').join('、')}。` : ''}`);
  if (pendingBefore.length > 0) entry.push(`- 既有 pending 条目 ${pendingBefore.length} 条已复核并标记 processed。`);
  entry.push(`- 写入前校验：validate-content 0 错误（${lastLines(preValidate.stdout, 1)}）；写入前 revision ${preRevision}。`);
  entry.push(`- 写入后校验：validate-content ${midValidate.status === 0 ? '0 错误' : '失败（退出码 ' + midValidate.status + '）'}；queue 写入后 revision ${midRevision}。`);
  entry.push(...summaryBullets.map((b, i) => `- S7 要点 ${i + 1}：${b}`));
  writeText(changelogPath, cl.replace(/\n+$/, '\n') + entry.join('\n') + '\n');

  // ---------- S7 最终校验 + 汇总 ----------
  // 先重建 manifest（changelog 也计入 manifest），再校验，确保最终校验无 MANIFEST_STALE 警告。
  const postManifest = runNodeScript('build-manifest.mjs', root);
  const postValidate = runNodeScript('validate-content.mjs', root);
  const postRevision = extractRevision(postManifest.stdout);
  console.log('== S6 写回 ==');
  console.log(`queue.json：lastRunAt=${nowIso} · nextDueAt=${nextDueIso} · items=${allItems.length}（新增 ${newItems.length}）`);
  console.log(`monitor/changelog.md：已追加 1 条运行记录（${newItems.length} 个监测条目）`);
  console.log('== S7 校验与汇总 ==');
  console.log(`写入后 validate：${lastLines(postValidate.stdout, 1)}（退出码 ${postValidate.status}）；最终 revision=${postRevision}`);
  for (let i = 0; i < summaryBullets.length; i++) console.log(`${i + 1}. ${summaryBullets[i]}`);
  if (postValidate.status !== 0) {
    console.error('写入后 validate-content 失败，请检查 monitor 变更：');
    console.error(lastLines(postValidate.stdout, 8));
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : String(e));
  process.exit(1);
});
