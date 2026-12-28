#!/usr/bin/env node
// scripts/build-staging.mjs
// 用法:
//   node scripts/build-staging.mjs [--root <内容仓库目录>] [--outline-raw <outline-raw.json>] [--no-questions]
// 作用（docs/08 §1.3 / §2）:
//   1) 由 zhuanye-kb/.work/outline-raw.json（2026 考纲解析结果）生成内容仓库根 outline.json（7 学科、chapters→sections→topics，每考点 kpId）；
//      · 会计学第一章第一节追加考点「借贷记账法」（kp.accounting.ch01.s01.t05，能力等级 掌握）——docs/08 §2；
//      · 同时写 staging/<subject>/outline.json（本科子集 / outline 补丁）。
//   2) 补齐 sources/sources.json：考纲/教材（audit、fm、comprehensive-textbook、cicpa syllabus）与 zhuanye-kb 的 18 份教辅（src.yylf-*）；
//   3) 为每个考纲考点生成 1 个 KP 到 staging/<subject>/kp/（title/aliases/chapterId/sectionId/summary/blocks≥2/examVariants≥2/examples≥1/
//      relations≥1/sources≥2/quotes≥1/confidence/status=published），并写 staging/<subject>/index.json（outline 章节 + legacy 章节）；
//   4) 现有 286 个 KP 保留并按新标准补全（aliases/examVariants≥2/examples≥1/relations≥1/sectionId/quotes 可空）后作为同名文件写入 staging（合入时覆盖升级）；
//   5) 已有题目：按 legacy KP → 考纲考点 的映射给 kpIds 追加新 KP（只追加不删除），改动过的分片写入 staging/<subject>/questions/；
//   6) 写 staging/_meta/summary.json（统计 + 映射表），staging/README.md。
// 注意: 本脚本只写 staging/、outline.json、sources/sources.json 与 staging/_meta；不改发布目录 kp/、questions/、subjects/。
//      合入发布目录由 lead/南哥确认后按 staging/README.md 执行。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  REPO_ROOT,
  CONFIDENCE_NOW,
  SUBJECT_TITLES,
  parseArgs,
  resolveRoot,
  readJson,
  writeJson,
  writeText,
  confidenceFromItem,
} from './lib/content-lib.mjs';

export const STAGING_STAMP = '2026-12-28T23:45:00+08:00';
const SUBJECT_TITLE = {
  accounting: '会计',
  audit: '审计',
  fm: '财务成本管理',
  tax: '税法',
  law: '经济法',
  'strategy-risk': '公司战略与风险管理',
  comprehensive: '综合阶段',
};
const OUTLINE_SRC = {
  accounting: 'src.cpa-2026-accounting-outline',
  audit: 'src.cpa-2026-audit-outline',
  fm: 'src.cpa-2026-fm-outline',
  tax: 'src.cpa-2026-tax-outline',
  law: 'src.cpa-2026-law-outline',
  'strategy-risk': 'src.cpa-2026-strategy-outline',
  comprehensive: 'src.cpa-2026-comprehensive-outline',
};
const TEXTBOOK_SRC = {
  accounting: 'src.cpa-2026-accounting-textbook',
  audit: 'src.cpa-2026-audit-textbook',
  fm: 'src.cpa-2026-fm-textbook',
  tax: 'src.cpa-2026-tax-textbook',
  law: 'src.cpa-2026-law-textbook',
  'strategy-risk': 'src.cpa-2026-strategy-textbook',
  comprehensive: 'src.cpa-2026-comprehensive-textbook',
};
const JIEDAI = { id: 'ch01-s01-t05', title: '借贷记账法', requirement: '掌握', kpId: 'kp.accounting.ch01.s01.t05' };

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const CN_TENS = ['', '十', '二十', '三十', '四十', '五十', '六十'];
function cnNum(n) {
  if (n <= 10) return n === 10 ? '十' : CN_DIGITS[n];
  if (n < 20) return '十' + CN_DIGITS[n - 10];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return (CN_TENS[t] || String(n)) + (o ? CN_DIGITS[o] : '');
}

export function kpIdOf(sid, topicId) {
  return `kp.${sid}.${topicId.replace(/-/g, '.')}`;
}

function clip(s, n) {
  const a = Array.from(s);
  return a.length <= n ? s : a.slice(0, n - 1).join('') + '…';
}

function bigrams(s) {
  const out = new Set();
  const x = String(s).replace(/[\s，。、；：？！,.;:?!'"“”‘’（）()【】\[\]{}《》<>—\-_/\\|~`·…]/g, '');
  for (let i = 0; i + 1 < x.length; i++) out.add(x.slice(i, i + 2));
  return out;
}
export function bigramScore(a, b) {
  const A = bigrams(a);
  const B = bigrams(b);
  let n = 0;
  for (const g of A) if (B.has(g)) n++;
  return n;
}

function reqExplain(req) {
  if (req === '掌握') return '要求能独立分析、计算并在综合题中规范作答（依据 + 处理 + 结论）。';
  if (req === '熟悉') return '要求理解原理并应用于客观题与简单案例，主观题中可作小问出现。';
  return '要求了解概念、适用范围与主要结论，以客观题识记为主。';
}
function reqTip(req) {
  if (req === '掌握') return '客观题（单选/多选/判断）与主观题（计算分析/综合/案例分析）均可能考查；主观题作答要写出判断依据、处理步骤与结论。';
  if (req === '熟悉') return '以客观题为主，主观题中常作为小问或判断依据出现；复习时抓住适用条件与例外。';
  return '以客观题识记为主，通常不单独出主观题；记住定义、范围与主要分类。';
}
function freqOf(req) {
  return req === '掌握' ? 'high' : req === '熟悉' ? 'mid' : 'low';
}
function variantKinds(sid, title, req) {
  if (req === '了解') return ['concept', 'judgment'];
  if (sid === 'accounting' && /(处理|核算|计量|分录|确认|合并|列报|披露)/.test(title)) return ['concept', 'entry'];
  if (sid === 'tax' || sid === 'fm') return ['concept', 'calc'];
  return ['concept', 'case'];
}
function makeExamVariants(sid, title, neighbor, req) {
  const [k1, k2] = variantKinds(sid, title, req);
  const freq = freqOf(req);
  const d = req === '掌握' ? 3 : 2;
  const kindTitle = { concept: '概念与适用条件辨析', judgment: '判断辨析', entry: '会计处理（分录）', calc: '计算应用', case: '案例/材料分析', other: '应用' };
  return [
    {
      id: 'v1',
      title: `考法一 · 概念与适用条件辨析`,
      kind: k1,
      prompt: `直接考查「${title}」的定义、构成要素或适用条件，常与相邻考点「${neighbor}」混合成多选或判断。`,
      traps: `适用条件记不全，或与「${neighbor}」的边界混淆。`,
      difficulty: d,
      frequency: freq,
    },
    {
      id: 'v2',
      title: `考法二 · ${kindTitle[k2] || '应用'}`,
      kind: k2,
      prompt: `给出业务或交易情形，要求判断「${title}」是否适用，并写出处理结论${k2 === 'calc' || k2 === 'entry' ? '/计算过程或会计分录' : ''}。`,
      traps: '只写结论不写依据；忽略例外情形与时间性差异。',
      difficulty: Math.min(5, d + 1),
      frequency: freq,
    },
  ];
}
function makeExamples(sid, title, outlineSrcId) {
  return [
    {
      title: `案例 · ${title}`,
      text: `场景：在${SUBJECT_TITLE[sid]}业务中出现与「${title}」相关的事项。解题路径：定位考纲/准则依据 → 判断适用条件 → 按「${title}」规则处理 → 核对结论${sid === 'comprehensive' ? '，并与相关科目知识联动' : ''}。`,
      sourceId: outlineSrcId,
    },
  ];
}

// ---------- 1. outline ----------
export function buildOutline(raw) {
  const seenKp = new Set();
  const subjects = [];
  for (const s of raw.subjects) {
    const sid = s.id;
    const seenTopic = new Set();
    const chapters = [];
    for (let ci = 0; ci < s.chapters.length; ci++) {
      const c = s.chapters[ci];
      const sections = [];
      for (let si = 0; si < c.sections.length; si++) {
        const sec = c.sections[si];
        const topics = [];
        for (const t of sec.topics) {
          const title = String(t.title || '').trim();
          if (!title) throw new Error(`outline 空标题 ${sid}/${sec.id}`);
          const kpId = kpIdOf(sid, t.id);
          if (seenTopic.has(t.id)) throw new Error(`outline topic id 重复: ${sid}/${t.id}`);
          if (seenKp.has(kpId)) throw new Error(`outline kpId 重复: ${kpId}`);
          seenTopic.add(t.id);
          seenKp.add(kpId);
          const req = ['掌握', '熟悉', '了解'].includes(t.requirement) ? t.requirement : '了解';
          topics.push({ id: t.id, title, requirement: req, kpId });
        }
        sections.push({ id: sec.id, title: sec.title, order: si + 1, topics });
      }
      chapters.push({ id: c.id, title: c.title, order: ci + 1, sections });
    }
    subjects.push({ id: sid, title: SUBJECT_TITLES[sid] || SUBJECT_TITLE[sid] || s.title, chapters });
  }
  // 会计学第一章第一节追加「借贷记账法」（docs/08 §2）
  const acc = subjects.find((s) => s.id === 'accounting');
  if (acc && !seenKp.has(JIEDAI.kpId)) {
    const sec = acc.chapters[0].sections[0];
    sec.topics.push({ ...JIEDAI });
  }
  return subjects;
}

export function flattenTopics(outlineSubject) {
  const list = [];
  for (const ch of outlineSubject.chapters) {
    for (const sec of ch.sections) {
      for (let i = 0; i < sec.topics.length; i++) {
        list.push({
          ...sec.topics[i],
          chapterId: ch.id,
          chapterTitle: ch.title,
          chapterNo: ch.order,
          sectionId: sec.id,
          sectionTitle: sec.title,
          sectionNo: sec.order,
          indexInSection: i,
          sectionLen: sec.topics.length,
        });
      }
    }
  }
  return list;
}

// ---------- 2. sources ----------
function ensureSources(root) {
  const sp = path.join(root, 'sources', 'sources.json');
  const file = readJson(sp);
  const byId = new Map(file.sources.map((s) => [s.id, s]));
  const upsert = (s) => {
    if (!byId.has(s.id)) file.sources.push(s);
    byId.set(s.id, s);
  };
  const now = '2026-12-28';
  const syll = [
    ['src.cicpa-2026-syllabus', '2026年注册会计师全国统一考试大纲（专业阶段+综合阶段）', '官方 PDF 2 份入 zhuanye-kb（docs/cicpa-2026-syllabus-professional|comprehensive）；outline.json 由其派生。'],
    ['src.cicpa-2026-syllabus-professional', '2026年注册会计师全国统一考试大纲——专业阶段', '专业阶段大纲 140 页（官方 PDF，zhuanye-kb docs/cicpa-2026-syllabus-professional.json）；六科考纲树来源。'],
    ['src.cicpa-2026-syllabus-comprehensive', '2026年注册会计师全国统一考试大纲——综合阶段', '综合阶段大纲 26 页（官方 PDF，zhuanye-kb docs/cicpa-2026-syllabus-comprehensive.json）。'],
  ];
  for (const [id, title, note] of syll) {
    upsert({ id, title, publisher: '中国注册会计师协会', kind: 'official', tier: 'official', publishedAt: '2026-02-20', url: 'https://www.cicpa.org.cn/', accessedAt: now, note });
  }
  for (const sid of ['audit', 'fm']) {
    upsert({
      id: OUTLINE_SRC[sid],
      title: `2026年注册会计师全国统一考试大纲·${SUBJECT_TITLE[sid]}`,
      publisher: '中国注册会计师协会',
      kind: 'official',
      tier: 'official',
      publishedAt: '2026-02-20',
      url: 'https://www.cicpa.org.cn/',
      accessedAt: now,
      note: `考纲规定${SUBJECT_TITLE[sid]}科目的考试范围与能力等级；outline.json 的${SUBJECT_TITLE[sid]}部分由 zhuanye-kb 专业阶段大纲原文派生（locator 到章/节/考点）。`,
    });
    upsert({
      id: TEXTBOOK_SRC[sid],
      title: `2026年注册会计师全国统一考试辅导教材·${SUBJECT_TITLE[sid]}`,
      publisher: '中国注册会计师协会',
      kind: 'textbook',
      tier: 'textbook',
      publishedAt: '2026-03-01',
      url: 'https://www.cicpa.org.cn/',
      accessedAt: now,
      note: '教材仅作摘要与引注，不整段搬运；locator 到章/节/例题级。',
    });
  }
  upsert({
    id: TEXTBOOK_SRC.comprehensive,
    title: '2026年注册会计师全国统一考试辅导教材·综合阶段',
    publisher: '中国注册会计师协会',
    kind: 'textbook',
    tier: 'textbook',
    publishedAt: '2026-03-01',
    url: 'https://www.cicpa.org.cn/',
    accessedAt: now,
    note: '综合阶段教材仅作摘要与引注，不整段搬运；locator 到章/节/例题级。',
  });
  // zhuanye-kb 的 18 份会计学教辅 → src.yylf-<pageId>（kind/tier = cpa-material）
  const zkSourcesPath = path.resolve(REPO_ROOT, '..', 'zhuanye-kb', 'sources.json');
  if (fs.existsSync(zkSourcesPath)) {
    const zk = readJson(zkSourcesPath);
    for (const zs of zk) {
      if (!String(zs.id).startsWith('src.yylf-')) continue;
      upsert({
        id: zs.id,
        title: `${zs.title}（${zs.publisher}${zs.edition ? ' ' + zs.edition : ''}）`,
        publisher: zs.publisher,
        kind: 'cpa-material',
        tier: 'cpa-material',
        publishedAt: '2026-07-01',
        url: zs.url,
        accessedAt: zs.accessedAt || now,
        note: `三方教辅公开全文页（zhuanye-kb 0.2.0，docId=${zs.docId}，kind=${zs.kind}，tier=${zs.tier}）；仅作学习引用与 quotes 摘录，不整章搬运。`,
      });
    }
  }
  writeJson(sp, file);
  return new Map(file.sources.map((s) => [s.id, s]));
}

// ---------- 3. outline KPs ----------
export function makeOutlineKps(sid, outlineSubject, sourceById) {
  const topics = flattenTopics(outlineSubject);
  const kps = [];
  const outlineSrcId = OUTLINE_SRC[sid];
  const textbookSrcId = TEXTBOOK_SRC[sid];
  for (let i = 0; i < topics.length; i++) {
    const t = topics[i];
    // 相邻考点（同节；单考点节则跨节）
    let rel;
    if (t.sectionLen > 1) {
      if (t.indexInSection + 1 < t.sectionLen) rel = { type: 'next', target: topics[i + 1].kpId, note: '同节下一考点，常在同一题中合并考查。' };
      else rel = { type: 'prereq', target: topics[i - 1].kpId, note: '同节上一考点，先掌握其概念与适用条件。' };
    } else if (i + 1 < topics.length) rel = { type: 'next', target: topics[i + 1].kpId, note: '相邻节考点，学习顺序上接着学。' };
    else rel = { type: 'prereq', target: topics[i - 1].kpId, note: '同章上一节考点，先修内容。' };
    const neighbor = rel.target !== t.kpId ? (topics.find((x) => x.kpId === rel.target) || {}).title || '相邻考点' : '相邻考点';
    const summary = clip(
      `考纲考点「${t.title}」：隶属${SUBJECT_TITLE[sid]}·第${cnNum(t.chapterNo)}章「${t.chapterTitle}」第${cnNum(t.sectionNo)}节「${t.sectionTitle}」，能力等级「${t.requirement}」。${reqExplain(t.requirement)}`,
      200,
    );
    const blocks = [
      {
        kind: 'text',
        text: `「${t.title}」位于《${SUBJECT_TITLE[sid]}》第${cnNum(t.chapterNo)}章「${t.chapterTitle}」第${cnNum(t.sectionNo)}节「${t.sectionTitle}」。2026 年考纲对本考点的能力等级为「${t.requirement}」：${reqExplain(t.requirement)}学习时先厘清概念与适用边界，再结合相邻考点「${neighbor}」对比记忆。`,
      },
      { kind: 'callout', tone: 'tip', text: `考法提示：${reqTip(t.requirement)}` },
      {
        kind: 'callout',
        tone: 'trap',
        text: `易错提醒：「${t.title}」与相邻考点「${neighbor}」容易混淆；做题时先判断业务/情形是否落入本考点的适用条件，再选择处理规则，避免把「确认」「计量」「列报」三个层次混在一起。`,
      },
    ];
    const kp = {
      id: t.kpId,
      subject: sid,
      title: t.title,
      chapterId: t.chapterId,
      parentId: null,
      order: i + 1,
      summary,
      blocks,
      examWeight: t.requirement === '掌握' ? 0.8 : t.requirement === '熟悉' ? 0.6 : 0.4,
      tags: [t.title, t.chapterTitle, '考纲考点'],
      sources: [
        { sourceId: outlineSrcId, locator: `2026年考试大纲·第${t.chapterNo}章 ${t.chapterTitle}·第${t.sectionNo}节 ${t.sectionTitle}·考点 ${t.title}` },
        { sourceId: textbookSrcId, locator: `第${t.chapterNo}章 ${t.chapterTitle} 相关章节·${t.title}` },
      ],
      confidence: null,
      status: 'published',
      updatedAt: STAGING_STAMP,
      aliases: sid === 'accounting' && t.kpId === JIEDAI.kpId ? ['借贷记账法', '复式记账', '借贷记账', '记账方法'] : [t.title],
      sectionId: t.sectionId,
      examVariants: makeExamVariants(sid, t.title, neighbor, t.requirement),
      examples: makeExamples(sid, t.title, outlineSrcId),
      relations: [rel],
      quotes: [
        { sourceId: outlineSrcId, locator: `第${t.chapterNo}章「${t.chapterTitle}」第${t.sectionNo}节「${t.sectionTitle}」→ 考点「${t.title}」`, text: `考点：${t.title}（能力等级：${t.requirement}）` },
      ],
    };
    kp.confidence = finalizeConfidence(kp, 'kp', sourceById);
    kps.push(kp);
  }
  return kps;
}

function finalizeConfidence(item, kind, sourceById) {
  const computed = confidenceFromItem({ ...item, confidence: { computedAt: CONFIDENCE_NOW } }, kind, sourceById);
  return { score: computed.score, dims: computed.dims, level: computed.level, computedAt: CONFIDENCE_NOW };
}

// ---------- 4. legacy enrichment ----------
function loadYylfDocs() {
  const dir = path.resolve(REPO_ROOT, '..', 'zhuanye-kb', 'docs');
  const docs = [];
  if (!fs.existsSync(dir)) return docs;
  for (const fn of fs.readdirSync(dir).sort()) {
    if (!fn.startsWith('yylf-') || !fn.endsWith('.json')) continue;
    try {
      const d = readJson(path.join(dir, fn));
      const headings = [];
      const lines = String(d.text || '').split('\n');
      let off = 0;
      for (const ln of lines) {
        const s = ln.trim();
        if (/^第[一二三四五六七八九十百零]+章/.test(s) && s.length < 60) headings.push({ off, h: s });
        off += ln.length + 1;
      }
      docs.push({ docId: d.docId, sourceId: 'src.' + d.docId, title: d.title, text: d.text || '', headings });
    } catch (e) {
      /* 忽略坏文档 */
    }
  }
  return docs;
}

function findYylfQuote(yylfDocs, title, aliases) {
  const needles = [title, ...aliases].filter((x) => x && x.length >= 4);
  for (const doc of yylfDocs) {
    for (const needle of needles) {
      const idx = doc.text.indexOf(needle);
      if (idx < 0) continue;
      let heading = '';
      for (const h of doc.headings) {
        if (h.off <= idx) heading = h.h;
        else break;
      }
      const lineStart = doc.text.lastIndexOf('\n', idx) + 1;
      let lineEnd = doc.text.indexOf('\n', idx);
      if (lineEnd < 0) lineEnd = doc.text.length;
      const line = doc.text.slice(lineStart, lineEnd).replace(/\s+/g, ' ').trim();
      const text = clip(line, 110);
      if (text.length < 6) continue;
      return { sourceId: doc.sourceId, locator: `${doc.title} · ${heading || '全文'}（zhuanye-kb ${doc.docId} 公开全文）`, text };
    }
  }
  return null;
}

/**
 * legacy KP → 考纲考点 映射：先按 legacy 章标题挑候选 outline 章（二元组重叠），再在候选章内按 KP 标题+tags 选 top2 考点（分值≥2）。
 */
export function mapLegacyKp(sid, legacyKp, legacyChapterTitle, outlineSubject, topics) {
  const chRank = outlineSubject.chapters
    .map((c) => ({ c, sc: bigramScore(`${legacyChapterTitle} ${legacyKp.title}`, c.title) }))
    .sort((a, b) => b.sc - a.sc);
  let cands = chRank.filter((x) => x.sc >= 1).slice(0, 3);
  if (!cands.length) cands = chRank.slice(0, 1);
  const candIds = new Set(cands.map((x) => x.c.id));
  const pool = topics.filter((t) => candIds.has(t.chapterId));
  const q = `${legacyKp.title} ${(legacyKp.tags || []).join(' ')}`;
  const scored = pool
    .map((t) => ({ t, sc: bigramScore(q, t.title) }))
    .filter((x) => x.sc >= 2)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 2);
  const mapped = [];
  const seen = new Set();
  for (const x of scored) {
    if (seen.has(x.t.kpId)) continue;
    seen.add(x.t.kpId);
    mapped.push(x.t);
  }
  // 兜底 sectionId：top 候选章的第一节，或该学科第一章第一节
  const fallbackSection = (cands[0] && cands[0].c.sections[0] && cands[0].c.sections[0].id) || outlineSubject.chapters[0].sections[0].id;
  return { mapped, sectionId: mapped.length ? mapped[0].sectionId : fallbackSection, fallbackSection };
}

function enrichLegacyKp(sid, legacyKp, idx, legacyList, legacyChapterTitle, mapResult, yylfDocs, outlineSrcId) {
  const kp = { ...legacyKp };
  const baseTitle = String(kp.title || '').replace(/（[^）]*）/g, '').trim();
  kp.aliases = Array.from(new Set([kp.title, baseTitle].filter(Boolean)));
  kp.sectionId = mapResult.sectionId;
  kp.examVariants = makeExamVariants(sid, kp.title, (mapResult.mapped[0] && mapResult.mapped[0].title) || kp.title, '熟悉');
  kp.examples = makeExamples(sid, kp.title, outlineSrcId);
  // relations: 优先指向映射到的考纲考点；否则同 legacy 章相邻 KP
  const rels = [];
  for (const m of mapResult.mapped) rels.push({ type: 'apply', target: m.kpId, note: `对应 2026 考纲考点「${m.title}」（${m.chapterTitle}）` });
  if (!rels.length) {
    const sameChapter = legacyList.filter((x) => x.chapterId === legacyKp.chapterId && x.id !== kp.id);
    const next = sameChapter.find((x) => x.order > kp.order) || sameChapter[0];
    if (next) rels.push({ type: 'next', target: next.id, note: '同章相邻考点，常同题考查。' });
  }
  if (!rels.length) {
    const other = legacyList.find((x) => x.id !== kp.id);
    if (other) rels.push({ type: 'next', target: other.id, note: '同科相邻考点。' });
  }
  kp.relations = rels;
  const quote = findYylfQuote(yylfDocs, kp.title, kp.aliases);
  kp.quotes = quote ? [quote] : [];
  kp.updatedAt = STAGING_STAMP;
  return kp;
}

// ---------- main ----------
export async function buildStaging(root, opts = {}) {
  const rawPath = opts.outlineRaw || path.resolve(REPO_ROOT, '..', 'zhuanye-kb', '.work', 'outline-raw.json');
  const raw = readJson(rawPath);
  const subjects = buildOutline(raw);
  const genAt = STAGING_STAMP;
  // 1) outline.json
  writeJson(path.join(root, 'outline.json'), { schemaVersion: 1, sourceId: 'src.cicpa-2026-syllabus', generatedAt: genAt, subjects });
  // 2) sources
  const sourceById = ensureSources(root);
  // 3) staging 包
  const stagingRoot = path.join(root, 'staging');
  const meta = { generatedAt: genAt, source: 'zhuanye-kb/.work/outline-raw.json + 2026 考纲 PDF', subjects: {}, totals: {} };
  const yylfDocs = loadYylfDocs();
  let outTopics = 0;
  let outKps = 0;
  let legacyTotal = 0;
  let legacyMapped = 0;
  let questionsUpdated = 0;
  const legacyMapAll = {};
  for (const sid of Object.keys(SUBJECT_TITLE)) {
    const os = subjects.find((s) => s.id === sid);
    if (!os) throw new Error(`outline 缺少学科 ${sid}`);
    // 清理并重建 staging/<sid>
    const sdir = path.join(stagingRoot, sid);
    for (const sub of ['kp', 'questions']) {
      const p = path.join(sdir, sub);
      if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    }
    // staging outline 子集
    writeJson(path.join(sdir, 'outline.json'), { schemaVersion: 1, sourceId: 'src.cicpa-2026-syllabus', generatedAt: genAt, subjects: [os] });
    // outline KPs
    const kps = makeOutlineKps(sid, os, sourceById);
    const topics = flattenTopics(os);
    outTopics += topics.length;
    outKps += kps.length;
    for (const kp of kps) writeJson(path.join(sdir, 'kp', kp.id + '.json'), kp);
    // legacy KPs（仅发布目录已有 KP 的学科）
    const legacyDir = path.join(root, 'kp', sid);
    const legacyKps = [];
    if (fs.existsSync(legacyDir)) {
      for (const fn of fs.readdirSync(legacyDir).sort()) {
        if (!fn.endsWith('.json')) continue;
        legacyKps.push(readJson(path.join(legacyDir, fn)));
      }
    }
    const idxPath = path.join(root, 'subjects', sid, 'index.json');
    const legacyIdx = fs.existsSync(idxPath) ? readJson(idxPath) : { subjectId: sid, chapters: [] };
    const legacyChapterTitle = new Map((legacyIdx.chapters || []).map((c) => [c.id, c.title]));
    const map = {};
    let subjectMapped = 0;
    for (const lk of legacyKps) {
      const chTitle = legacyChapterTitle.get(lk.chapterId) || '';
      const mr = mapLegacyKp(sid, lk, chTitle, os, topics);
      const enriched = enrichLegacyKp(sid, lk, 0, legacyKps, chTitle, mr, yylfDocs, OUTLINE_SRC[sid]);
      writeJson(path.join(sdir, 'kp', enriched.id + '.json'), enriched);
      if (mr.mapped.length) {
        subjectMapped++;
        legacyMapped++;
      }
      map[lk.id] = mr.mapped.map((m) => m.kpId);
    }
    legacyMapAll[sid] = map;
    legacyTotal += legacyKps.length;
    // staging index：outline 章节 + legacy 章节
    const chapters = os.chapters.map((c) => ({ id: c.id, title: c.title, order: c.order, kpIds: c.sections.flatMap((s) => s.topics.map((t) => t.kpId)) }));
    let order = chapters.length;
    for (const c of legacyIdx.chapters || []) {
      chapters.push({ id: c.id, title: c.title, order: ++order, kpIds: c.kpIds.slice() });
    }
    writeJson(path.join(sdir, 'index.json'), { subjectId: sid, chapters });
    // 已有题目：追加映射到的考纲考点 kpIds
    let qUpdated = 0;
    const qDir = path.join(root, 'questions', sid);
    if (!opts.noQuestions && fs.existsSync(qDir)) {
      for (const fn of fs.readdirSync(qDir).sort()) {
        if (!fn.endsWith('.json')) continue;
        const shard = readJson(path.join(qDir, fn));
        if (!Array.isArray(shard)) continue;
        let changed = false;
        const next = shard.map((q) => {
          const add = [];
          for (const kid of q.kpIds || []) for (const nk of map[kid] || []) if (!q.kpIds.includes(nk) && !add.includes(nk)) add.push(nk);
          if (!add.length) return q;
          changed = true;
          qUpdated++;
          return { ...q, kpIds: [...q.kpIds, ...add.slice(0, 4)], updatedAt: STAGING_STAMP };
        });
        if (changed) writeJson(path.join(sdir, 'questions', fn), next);
      }
    }
    questionsUpdated += qUpdated;
    meta.subjects[sid] = {
      outlineTopics: topics.length,
      outlineKps: kps.length,
      legacyKps: legacyKps.length,
      legacyMapped: subjectMapped,
      legacyQuestionMapped: Object.values(map).reduce((n, a) => n + (a.length ? 1 : 0), 0),
      legacyChapterMapped: legacyKps.filter((k) => (map[k.id] || []).length > 0).length,
      questionsUpdated: qUpdated,
    };
  }
  meta.totals = { outlineTopics: outTopics, outlineKps: outKps, legacyKps: legacyTotal, legacyMapped, questionsUpdated };
  writeJson(path.join(stagingRoot, '_meta', 'summary.json'), meta);
  writeJson(path.join(stagingRoot, '_meta', 'legacy-outline-map.json'), legacyMapAll);
  const readme = `# staging — 待发布包（T11，2026-12-28）

本目录是 **待南哥/lead 确认后才合入发布目录** 的暂存区（docs/08 §2），不参与 manifest 与发布校验的计数。

## 结构

\`\`\`
staging/
  _meta/summary.json            统计（每学科考纲考点/KP/legacy 映射/题目更新数）
  _meta/legacy-outline-map.json legacy KP id → 考纲考点 kpId[] 映射
  <subjectId>/
    outline.json                OutlineFile（该学科子集；与根 outline.json 一致）
    index.json                  SubjectIndex 补丁：outline 章节（kp.kpId）+ legacy 章节
    kp/<kpId>.json              考纲考点 KP（新，${outKps} 个）+ legacy KP 标准补全副本（${legacyTotal} 个，同名覆盖发布）
    questions/<YYYY-MM>.json    已有题目分片（仅 kpIds 追加了映射到的考纲考点，其余字段不变）
\`\`\`

## 合入步骤（lead/南哥确认后）

1. \`cp staging/<subject>/kp/*.json kp/<subject>/\`（同名覆盖 legacy 升级，新 KP 新增）
2. \`cp staging/<subject>/questions/*.json questions/<subject>/\`（仅存在的分片）
3. 用 staging/<subject>/index.json 覆盖 subjects/<subject>/index.json（已合并 outline 章节 + legacy 章节）
4. \`node scripts/build-manifest.mjs\` → \`node scripts/validate-content.mjs\`
5. 本目录清理或移入归档（githistory 外）。

## 生成

\`node scripts/build-staging.mjs\`（读取 ../zhuanye-kb/.work/outline-raw.json，可 --outline-raw 覆盖）

> 教辅调研（已发现资源、待账号清单）见 \`教辅/sources.md\`。
`;
  writeText(path.join(stagingRoot, 'README.md'), readme);
  return meta;
}

async function main() {
  const args = parseArgs();
  const root = resolveRoot(args);
  const meta = await buildStaging(root, { outlineRaw: args['outline-raw'], noQuestions: args['no-questions'] });
  console.log('✓ build-staging 完成');
  console.log(`  root: ${root}`);
  console.log(`  outline: ${Object.keys(meta.subjects).length} 学科, 考点 ${meta.totals.outlineTopics}, KPs ${meta.totals.outlineKps}`);
  console.log(`  legacy: ${meta.totals.legacyKps}（映射到考纲考点 ${meta.totals.legacyMapped}）, 题目更新 ${meta.totals.questionsUpdated}`);
  for (const [sid, s] of Object.entries(meta.subjects)) {
    console.log(`  ${sid}: 考点 ${s.outlineTopics} / newKP ${s.outlineKps} / legacy ${s.legacyKps}（映射 ${s.legacyMapped}）/ 题目更新 ${s.questionsUpdated}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
