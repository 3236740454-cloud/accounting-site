#!/usr/bin/env node
// scripts/check-duplicates.mjs
// 用法:
//   node scripts/check-duplicates.mjs [--root <内容仓库目录>] [--threshold 0.9] [--out reports/duplicates.md] [--no-write] [--max-pairs 200]
// 作用（04 §4）:
//   - 重复 ID 检查（题目、KP、来源）；
//   - 题干归一化（去空白与标点、全角转半角、小写）后，用字符二元组 Jaccard 相似度比较，
//     ≥ threshold（默认 0.9）的题对全部报告（不自动删除）；
//   - 选项集合完全相同（归一化后）的题对单独列出（可能是同一题换皮）；
//   - 报告写入 reports/duplicates.md（reports/ 不参与 manifest），控制台打印摘要。
// 退出码: 0（仅报告，不因发现重复而失败；需要门禁时看报告或自行加 --fail-on-duplicates）。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, resolveRoot, loadContent, writeText, DEFAULT_BUILT_AT, toPosix } from './lib/content-lib.mjs';

const PUNCT_RE = /[\s\u3000，。、；：？！,.;:?!'"“”‘’（）()【】\[\]{}《》<>—\-_/\\|~`·…]+/g;

export function normalizeText(s) {
  return String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(PUNCT_RE, '');
}

function bigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return a.size === b.size ? 1 : 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (large.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function analyzeDuplicates(root, opts = {}) {
  const threshold = opts.threshold ?? 0.9;
  const cd = loadContent(root);
  const dupIds = { questions: [], kps: [], sources: [] };
  const questions = [];
  const kpIds = new Set();
  for (const [, list] of cd.kpFilesBySubject) {
    for (const f of list) {
      if (!f.data || typeof f.data !== 'object') continue;
      if (kpIds.has(f.data.id)) dupIds.kps.push(f.data.id);
      kpIds.add(f.data.id);
    }
  }
  const qSeen = new Set();
  for (const [, shards] of cd.questionShardsBySubject) {
    for (const sh of shards) {
      if (!Array.isArray(sh.data)) continue;
      for (const q of sh.data) {
        if (!q || typeof q !== 'object') continue;
        if (qSeen.has(q.id)) dupIds.questions.push(q.id);
        qSeen.add(q.id);
        questions.push(q);
      }
    }
  }
  if (cd.sources && Array.isArray(cd.sources.sources)) {
    const seen = new Set();
    for (const s of cd.sources.sources) {
      if (seen.has(s.id)) dupIds.sources.push(s.id);
      seen.add(s.id);
    }
  }

  const items = questions.map((q) => {
    const ns = normalizeText(q.stem);
    const optNorm = (q.options || []).map((o) => normalizeText(o.text)).sort().join('|');
    return { q, ns, grams: bigrams(ns), optNorm };
  });

  const pairs = [];
  const sameOptionPairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      // 长度差过大时 Jaccard 上界过低，跳过
      const maxLen = Math.max(a.grams.size, b.grams.size);
      const minLen = Math.min(a.grams.size, b.grams.size);
      if (maxLen > 0 && minLen / maxLen >= threshold) {
        const sim = jaccard(a.grams, b.grams);
        if (sim >= threshold) pairs.push({ a: a.q, b: b.q, sim });
      }
      if (a.q.type !== 'judge' && b.q.type !== 'judge' && a.optNorm && a.optNorm === b.optNorm) sameOptionPairs.push({ a: a.q, b: b.q });
    }
  }
  pairs.sort((x, y) => y.sim - x.sim);
  return { total: questions.length, threshold, pairs, sameOptionPairs, dupIds };
}

function fmtQ(q) {
  const stem = q.stem.length > 60 ? q.stem.slice(0, 60) + '…' : q.stem;
  return `\`${q.id}\`（${q.subject}）${stem}`;
}

export function renderDuplicateReport(result, root) {
  const { total, threshold, pairs, sameOptionPairs, dupIds } = result;
  const lines = [];
  lines.push('# 重复检测报告（check-duplicates）');
  lines.push('');
  lines.push(`- 内容仓库：\`${toPosix(root)}\``);
  lines.push(`- 生成时间（固定）：${DEFAULT_BUILT_AT}`);
  lines.push(`- 题目总数：${total}`);
  lines.push(`- 题干相似度阈值：${threshold}（归一化：NFKC、去空白与标点、小写；字符二元组 Jaccard）`);
  lines.push(`- 疑似重复题对（≥阈值）：**${pairs.length}** 对`);
  lines.push(`- 选项集合完全相同的题对：**${sameOptionPairs.length}** 对`);
  lines.push('');
  lines.push('## 1. 重复 ID');
  lines.push('');
  lines.push(`- 题目重复 ID：${dupIds.questions.length ? dupIds.questions.map((x) => `\`${x}\``).join('、') : '无'}`);
  lines.push(`- KP 重复 ID：${dupIds.kps.length ? dupIds.kps.map((x) => `\`${x}\``).join('、') : '无'}`);
  lines.push(`- 来源重复 ID：${dupIds.sources.length ? dupIds.sources.map((x) => `\`${x}\``).join('、') : '无'}`);
  lines.push('');
  lines.push('## 2. 题干相似度 ≥ 阈值的题对');
  lines.push('');
  if (pairs.length === 0) {
    lines.push('（无）');
  } else {
    lines.push('| # | 相似度 | 题目 A | 题目 B |');
    lines.push('|---|---|---|---|');
    pairs.slice(0, 300).forEach((p, i) => lines.push(`| ${i + 1} | ${p.sim.toFixed(3)} | ${fmtQ(p.a)} | ${fmtQ(p.b)} |`));
    if (pairs.length > 300) lines.push(`\n… 其余 ${pairs.length - 300} 对省略（见控制台或调高 --max-pairs 输出范围）`);
  }
  lines.push('');
  lines.push('## 3. 选项集合完全相同的题对（可能是同一题换皮）');
  lines.push('');
  if (sameOptionPairs.length === 0) {
    lines.push('（无）');
  } else {
    lines.push('| # | 题目 A | 题目 B |');
    lines.push('|---|---|---|');
    sameOptionPairs.slice(0, 200).forEach((p, i) => lines.push(`| ${i + 1} | ${fmtQ(p.a)} | ${fmtQ(p.b)} |`));
    if (sameOptionPairs.length > 200) lines.push(`\n… 其余 ${sameOptionPairs.length - 200} 对省略`);
  }
  lines.push('');
  lines.push('> 本报告只列示，不自动删除；处理方式：合并/改写/删除后重新运行 build-content、validate-content、build-manifest。');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const args = parseArgs();
  const root = resolveRoot(args);
  const threshold = args.threshold ? Number(args.threshold) : 0.9;
  const result = analyzeDuplicates(root, { threshold });
  const md = renderDuplicateReport(result, root);
  if (!args['no-write']) {
    const out = args.out ? path.resolve(String(args.out)) : path.join(root, 'reports/duplicates.md');
    writeText(out, md);
    console.log(`✓ 报告已写入 ${toPosix(out)}`);
  }
  console.log(`check-duplicates · 题目 ${result.total} 道 · 阈值 ${threshold}`);
  console.log(`  题干相似度 ≥ ${threshold} 的题对: ${result.pairs.length}`);
  console.log(`  选项集合完全相同的题对: ${result.sameOptionPairs.length}`);
  console.log(`  重复 ID: 题目 ${result.dupIds.questions.length} / KP ${result.dupIds.kps.length} / 来源 ${result.dupIds.sources.length}`);
  const maxPairs = args['max-pairs'] ? Number(args['max-pairs']) : 20;
  for (const p of result.pairs.slice(0, maxPairs)) {
    console.log(`  - [${p.sim.toFixed(3)}] ${p.a.id} ↔ ${p.b.id} | ${p.a.stem.slice(0, 30)}…`);
  }
  if (args['fail-on-duplicates'] && (result.pairs.length > 0 || result.sameOptionPairs.length > 0 || Object.values(result.dupIds).some((x) => x.length))) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
