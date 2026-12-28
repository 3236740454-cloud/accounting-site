#!/usr/bin/env node
// scripts/build-content.mjs
// 用法:
//   node scripts/build-content.mjs [--root <内容仓库目录>] [--subjects accounting,tax,...] [--keep-queue]
// 作用:
//   把 scripts/seed/ 下的学科种子（章节 / KP / 题目）组装为 04 §1 规定的内容仓库文件：
//   subjects.json、subjects/<id>/index.json、kp/<subject>/<kpId>.json、questions/<subject>/<YYYY-MM>.json、
//   sources/sources.json、search/synonyms.json、初始 monitor/queue.json（已存在则保留）。
//   同时按 03 §7 公式计算 confidence 快照（computedAt 固定 2026-12-28T10:00:00+08:00）。
//   种子只写学科内容；id / locator / confidence / 时间字段由本脚本统一生成。
//   注意: 不写 manifest.json（由 build-manifest.mjs 负责）；不改 accounting-site 源码。
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CONTENT_ROOT,
  CONFIDENCE_NOW,
  SUBJECT_IDS,
  parseArgs,
  resolveRoot,
  writeJson,
  confidenceFromItem,
} from './lib/content-lib.mjs';
import { SOURCE_LEDGER, SUBJECT_SOURCES, BASIC_ACCOUNTING_SOURCES, SUBJECTS_META, s, m, j } from './seed/_kit.mjs';
import { SYNONYMS } from './seed/synonyms.mjs';

const args = parseArgs();
const root = resolveRoot(args);
const now = new Date(CONFIDENCE_NOW);
const sourceById = new Map(SOURCE_LEDGER.map((s) => [s.id, s]));

function readJsonSafe(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

function fail(msg) {
  console.error(`✗ build-content: ${msg}`);
  process.exit(1);
}

function convertBlocks(blocks, kpId) {
  if (!Array.isArray(blocks) || blocks.length === 0) fail(`${kpId}: blocks 不能为空`);
  return blocks.map((b) => {
    if (!Array.isArray(b)) fail(`${kpId}: block 需为数组形式`);
    const [kind] = b;
    switch (kind) {
      case 'text':
        return { kind: 'text', text: String(b[1]) };
      case 'formula': {
        const o = { kind: 'formula', latex: String(b[1]) };
        if (b[2] !== undefined) o.text = String(b[2]);
        return o;
      }
      case 'callout':
        return { kind: 'callout', tone: b[1], text: String(b[2]) };
      case 'table':
        return { kind: 'table', headers: b[1].map(String), rows: b[2].map((r) => r.map(String)) };
      case 'case': {
        const o = { kind: 'case', title: String(b[1]), text: String(b[2]) };
        if (b[3] !== undefined) o.anchor = String(b[3]);
        return o;
      }
      default:
        fail(`${kpId}: 未知 block kind=${kind}`);
    }
  });
}

function fillTemplate(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

function buildSources(subjectId, vars, isQuestion, exNo, track = 'cpa') {
  const templates =
    track === 'basic' && subjectId === 'accounting' ? BASIC_ACCOUNTING_SOURCES : SUBJECT_SOURCES[subjectId];
  if (!templates) fail(`SUBJECT_SOURCES 缺少 ${subjectId}`);
  return templates.map((t, i) => {
    let locator = fillTemplate(t.template, vars);
    if (isQuestion && i === 1) locator += ` · 例${exNo}`;
    return { sourceId: t.sourceId, locator };
  });
}

function makeConfidence(item, kind) {
  const computed = confidenceFromItem({ ...item, confidence: { computedAt: CONFIDENCE_NOW } }, kind, sourceById);
  return { score: computed.score, dims: computed.dims, level: computed.level, computedAt: CONFIDENCE_NOW };
}

// —— 读取种子 ——
const seedModules = {
  accounting: './seed/accounting/index.mjs',
  tax: './seed/tax/index.mjs',
  law: './seed/law/index.mjs',
  'strategy-risk': './seed/strategy-risk/index.mjs',
  comprehensive: './seed/comprehensive/index.mjs',
};
const only = args.subjects ? String(args.subjects).split(',').map((x) => x.trim()).filter(Boolean) : null;
// 只对有种子（seed/<id>/index.mjs）的学科重建；audit/fm 的新 KP 由 build-staging.mjs 生成进 staging/，不走种子。
const subjectIds = only ?? Object.keys(seedModules);

const seeds = {};
for (const id of subjectIds) {
  const rel = seedModules[id];
  if (!rel) fail(`未知学科 ${id}`);
  try {
    const mod = await import(new URL(rel, import.meta.url).href);
    seeds[id] = mod.default;
  } catch (e) {
    fail(`加载种子失败 ${id}: ${e.message}`);
  }
  if (!seeds[id] || !Array.isArray(seeds[id].chapters)) fail(`种子 ${id} 缺少 chapters`);
}

// —— 清理输出目录（仅内容仓库内，重建前删除旧的分片与 KP 文件） ——
if (!only) {
  for (const d of ['kp', 'questions', 'subjects']) {
    fs.rmSync(path.join(root, d), { recursive: true, force: true });
  }
}
const allGlobalKpIds = new Set();
const summary = [];

for (const meta of SUBJECTS_META) {
  if (!seeds[meta.id]) continue;
  const seed = seeds[meta.id];
  const subjectId = meta.id;
  const chaptersOut = [];
  const kpFiles = [];
  const questionsAll = [];

  if (seed.id && seed.id !== subjectId) fail(`种子 id 不一致: ${seed.id} vs ${subjectId}`);
  const seenChapterIds = new Set();
  for (let ci = 0; ci < seed.chapters.length; ci++) {
    const ch = seed.chapters[ci];
    if (!ch.id || !ch.title) fail(`${subjectId}: 第 ${ci + 1} 章缺少 id/title`);
    if (seenChapterIds.has(ch.id)) fail(`${subjectId}: 重复 chapterId ${ch.id}`);
    seenChapterIds.add(ch.id);
    const chNo = ci + 1;
    // 轨道（南哥 m01774）：缺省 cpa；基础会计学章可自带 order（1..11）与 mergeInto。
    const track = ch.track === 'basic' ? 'basic' : 'cpa';
    const chOrder = ch.order ?? chNo;
    const kpIds = [];
    const extra = seed.extraQuestions || {};
    for (let ki = 0; ki < ch.kps.length; ki++) {
      const kp = ch.kps[ki];
      if (!kp.slug || !kp.title) fail(`${subjectId}/${ch.id}: KP 缺少 slug/title`);
      const kpId = `kp.${subjectId}.${kp.slug}`;
      if (allGlobalKpIds.has(kpId)) fail(`重复 kpId: ${kpId}`);
      allGlobalKpIds.add(kpId);
      const kpNo = ki + 1;
      const kpTrack = kp.track ?? track;
      const vars = { chNo: chOrder, chTitle: ch.title, kpNo, kpTitle: kp.title, exNo: 0 };
      const sources = buildSources(subjectId, vars, false, 0, kpTrack);
      const blocks = convertBlocks(kp.blocks, kpId);
      const kpRecord = {
        id: kpId,
        subject: subjectId,
        title: kp.title,
        chapterId: ch.id,
        parentId: kp.parentId ?? null,
        order: kpNo * 10,
        summary: kp.summary,
        blocks,
        examWeight: kp.examWeight,
        tags: kp.tags ?? [],
        sources,
        confidence: null,
        status: kp.status ?? 'published',
        updatedAt: '2026-12-20T10:00:00+08:00',
      };
      // 轨道 / 去重映射 / v2 字段：无则缺省（cpa 旧 KP 记录保持原样）
      if (kpTrack !== 'cpa') kpRecord.track = kpTrack;
      if (kp.canonicalId !== undefined && kp.canonicalId !== null) kpRecord.canonicalId = kp.canonicalId;
      for (const f of ['aliases', 'sectionId', 'examVariants', 'examples', 'relations', 'quotes']) {
        if (kp[f] !== undefined) kpRecord[f] = kp[f];
      }
      kpRecord.confidence = makeConfidence(kpRecord, 'kp');
      kpFiles.push({ rel: `kp/${subjectId}/${kpId}.json`, record: kpRecord });
      kpIds.push(kpId);

      // 题目：KP 自带 qs + extraQuestions[slug]
      const qs = [...(kp.qs ?? []), ...(extra[kp.slug] ?? [])];
      if (subjectId === 'comprehensive' && qs.length > 0) {
        fail(`comprehensive 为 system 学科，不应产出题目（${kpId} 有 ${qs.length} 题）`);
      }
      if (subjectId !== 'comprehensive' && qs.length === 0) {
        fail(`${kpId} 没有任何题目（主线/分支学科每个 KP 至少 1 题）`);
      }
      qs.forEach((q, qi) => {
        if (!q || !q.type || !q.stem || !q.explanation) fail(`${kpId} 第 ${qi + 1} 题缺少 type/stem/explanation`);
        if (!Array.isArray(q.options) || q.options.length < 2) fail(`${kpId} 第 ${qi + 1} 题 options 不足`);
        if (!Array.isArray(q.answer) || q.answer.length < 1) fail(`${kpId} 第 ${qi + 1} 题 answer 为空`);
        const eqVars = { ...vars, exNo: qi + 1 };
        const qSources = buildSources(subjectId, eqVars, true, qi + 1, kpTrack);
        const examRefs = Array.isArray(q.examRefs) ? q.examRefs : [];
        const kpIdsForQ = [kpId, ...(q.extraKpIds ?? [])];
        const expectedSeconds =
          q.expectedSeconds ??
          (q.type === 'judge' ? 20 + q.difficulty * 8 : q.type === 'multiple' ? 45 + q.difficulty * 10 : 30 + q.difficulty * 12);
        const rec = {
          id: null,
          subject: subjectId,
          kpIds: kpIdsForQ,
          ...(kpTrack !== 'cpa' ? { track: kpTrack } : {}),
          type: q.type,
          stem: q.stem,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation,
          difficulty: q.difficulty,
          expectedSeconds,
          examWeight: q.examWeight ?? kp.examWeight,
          examRefs,
          sources: qSources,
          confidence: null,
          status: q.status ?? 'published',
          tags: q.tags && q.tags.length ? q.tags : kp.tags ?? [],
          createdAt: null,
          updatedAt: null,
        };
        rec.confidence = makeConfidence(rec, 'question');
        questionsAll.push(rec);
      });
    }
    const chRecord = { id: ch.id, title: ch.title, order: chOrder, kpIds };
    if (track !== 'cpa') chRecord.track = track;
    if (ch.mergeInto !== undefined && ch.mergeInto !== null) chRecord.mergeInto = ch.mergeInto;
    chaptersOut.push(chRecord);
  }

  // —— 月度分片：每片 ≤300 题；≤300 全部放 2026-12；>300 时从 2026-11 起逐月排（2026-11、2026-12、2027-01…） ——
  const MAX_PER_SHARD = 300;
  const nextMonth = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  };
  let shardMonthList;
  if (questionsAll.length <= MAX_PER_SHARD) {
    shardMonthList = [{ month: '2026-12', count: questionsAll.length }];
  } else {
    shardMonthList = [];
    let remaining = questionsAll.length;
    let month = '2026-11';
    while (remaining > 0) {
      const count = Math.min(MAX_PER_SHARD, remaining);
      shardMonthList.push({ month, count });
      remaining -= count;
      month = nextMonth(month);
    }
  }
  let cursor = 0;
  for (const sh of shardMonthList) {
    if (sh.count === 0) continue;
    const [yy, mm] = sh.month.split('-');
    const shard = [];
    for (let k = 0; k < sh.count; k++) {
      const rec = questionsAll[cursor++];
      const seq = String(shard.length + 1).padStart(4, '0');
      rec.id = `q.${subjectId}.${yy}${mm}.${seq}`;
      rec.createdAt = `${sh.month}-20T10:00:00+08:00`;
      rec.updatedAt = `${sh.month}-20T10:00:00+08:00`;
      shard.push(rec);
    }
    writeJson(path.join(root, `questions/${subjectId}/${sh.month}.json`), shard);
  }

  // —— 写 KP 文件与学科索引 ——
  for (const f of kpFiles) writeJson(path.join(root, f.rel), f.record);
  writeJson(path.join(root, `subjects/${subjectId}/index.json`), { subjectId, chapters: chaptersOut });

  const subjectsWithQ = new Set();
  for (const q of questionsAll) for (const k of q.kpIds) subjectsWithQ.add(k);
  summary.push({
    subject: subjectId,
    chapters: chaptersOut.length,
    kps: kpFiles.length,
    questions: questionsAll.length,
    kpIdsWithQuestion: subjectsWithQ.size,
    shards: shardMonthList.filter((x) => x.count > 0).map((x) => `${x.month}:${x.count}`),
  });
}

// 未指定 --subjects 时写全量基础文件；指定时只写该学科的 index/kp/questions（避免覆盖其它学科）
if (!only) {
  writeJson(path.join(root, 'subjects.json'), SUBJECTS_META);
  // 来源清单：以 SOURCE_LEDGER 为基线；保留已有 sources.json 里的额外来源（build-staging 从 zhuanye-kb 补入的教辅/考纲/教材等），避免全量重建时丢失
  const sourcesPath = path.join(root, 'sources/sources.json');
  const prevSources = fs.existsSync(sourcesPath) ? readJsonSafe(sourcesPath).sources ?? [] : [];
  const merged = new Map(prevSources.map((s) => [s.id, s]));
  for (const s of SOURCE_LEDGER) merged.set(s.id, s);
  writeJson(sourcesPath, { sources: [...merged.values()] });
  writeJson(path.join(root, 'search/synonyms.json'), { version: 1, map: SYNONYMS });
  const queuePath = path.join(root, 'monitor/queue.json');
  if (!fs.existsSync(queuePath)) {
    writeJson(queuePath, { lastRunAt: null, nextDueAt: null, items: [] });
  }
}

console.log(`✓ build-content 完成 → ${root}`);
for (const r of summary) {
  console.log(`  ${r.subject}: chapters=${r.chapters} kps=${r.kps} questions=${r.questions} kpWithQ=${r.kpIdsWithQuestion} shards=${r.shards.join(',')}`);
}
const totalKp = summary.reduce((a, b) => a + b.kps, 0);
const totalQ = summary.reduce((a, b) => a + b.questions, 0);
console.log(`  TOTAL: kps=${totalKp} questions=${totalQ}`);
