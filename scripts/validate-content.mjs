#!/usr/bin/env node
// scripts/validate-content.mjs
// 用法:
//   node scripts/validate-content.mjs [--root <内容仓库目录>] [--json] [--quiet-warnings]
// 退出码: 0 = 无错误; 1 = 存在错误。
// 校验内容（04 §2 / §3 / §4 + docs/08 §1.2–§1.4 / §2）：
//   [v1 发布目录] subjects.json（须按 7 学科顺序的已发布子集）、subjects/<id>/index.json、kp/**、questions/**（每片 ≤300）、
//                 sources/sources.json、search/synonyms.json、monitor/queue.json、manifest.json
//   [v2 发布目录] outline.json（7 学科 chapters→sections→topics→kpId；topic.kpId 必须存在于 kp/ 或 staging/<id>/kp/；
//                 会计学每个考点均有 KP；存在含「借贷记账法」的会计学 KP（title/aliases））；
//                 kb/index.json + kb/docs/<docId>.json + kb/changelog.md（站内快照：src 存在、docId 一致、bytes/sha256 对齐文件、
//                 text ≤ 60000 字符、changelog 非空）；manifest files 必须覆盖 outline.json 与 kb/**（build-manifest 重建）
//   [v2 待合入包] staging/<subjectId>/{kp,questions,index.json,outline.json}（存在时校验）：
//                 每个 KP：id/路径/学科一致、sources+locator、confidence 按 03 §7 重算一致；
//                 新标准质量闸（错误）：aliases≥1、blocks≥2、examVariants≥2、examples≥1、relations≥1、sources≥1、sectionId 非空、
//                 status=published、score≥0.65；summary ≤200（schema）；examVariants[].id 不重复；relations.target 存在（任意 KP）；
//                 sectionId 必须在该学科 outline 的 sections 中；chapterId 必须在 staging index 中；
//                 staging index ↔ staging KP 一一对应；staging outline 必须与根 outline 的该学科子集完全一致；
//                 staging questions：schema、id 月份、kpIds 存在且同科、confidence 重算；不得与发布题目/上一份重复；
//                 quotes=0 → 聚合警告（「确无原文」时允许，sources 必填）。
//   警告: status=published 但 score<0.65；manifest 过期（内容改后未重建）。
// 说明: 不修改任何文件。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SUBJECT_IDS,
  SUBJECT_ROLE,
  parseArgs,
  resolveRoot,
  readJson,
  toPosix,
  sha256Hex,
  listManifestFiles,
  computeRevision,
  confidenceFromItem,
  confidenceMatches,
  loadContent,
} from './lib/content-lib.mjs';

let contracts = null;
export async function getContracts() {
  if (!contracts) {
    const { register } = await import('tsx/esm/api');
    register();
    contracts = await import('../packages/contracts/src/index.ts');
  }
  return contracts;
}

const SUBJECT_RE = SUBJECT_IDS.join('|');
const Q_ID_RE = new RegExp(`^q\\.(${SUBJECT_RE})\\.(\\d{4})(\\d{2})\\.(\\d{4})$`);
const KP_ID_RE = new RegExp(`^kp\\.(${SUBJECT_RE})\\.([a-z0-9]+(?:\\.[a-z0-9]+)*)$`);
const SRC_ID_RE = /^src\.[a-z0-9]+(?:-[a-z0-9]+)+$/;
const MONTH_FILE_RE = /^(\d{4})-(\d{2})\.json$/;
const KB_TEXT_MAX = 60000;

function fmtIssue(issue) {
  const p = issue.path && issue.path.length ? issue.path.join('.') : '(root)';
  return `${p}: ${issue.message}`;
}

export async function validateContent(root, opts = {}) {
  const {
    KnowledgePointSchema,
    QuestionSchema,
    SubjectsFileSchema,
    SubjectIndexSchema,
    SourcesFileSchema,
    SynonymsFileSchema,
    MonitorQueueSchema,
    ManifestSchema,
    OutlineFileSchema,
    KbIndexSchema,
    KbDocSchema,
    KbSourceEntrySchema,
  } = await getContracts();

  const errors = [];
  const warnings = [];
  const err = (code, message, file = '') => errors.push({ code, message, file });
  const warn = (code, message, file = '') => warnings.push({ code, message, file });
  const summary = {
    subjects: 0,
    kps: 0,
    questions: 0,
    eligibleKps: 0,
    eligibleQuestions: 0,
    stagingKps: 0,
    stagingQuestions: 0,
    outlineTopics: 0,
    outlineTopicsWithKp: 0,
    kbDocs: 0,
  };

  const addZod = (schema, data, label) => {
    const res = schema.safeParse(data);
    if (!res.success) {
      for (const issue of res.error.issues) err('SCHEMA', `${label} ${fmtIssue(issue)}`, label);
      return { ok: false, data: null };
    }
    return { ok: true, data: res.data };
  };

  const cd = loadContent(root);
  for (const pe of cd.parseErrors) err('JSON', pe.message, pe.file);
  const parseFailed = (rel) => cd.parseErrors.some((e) => e.file === rel);
  const readAt = (rel) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    } catch (e) {
      err('JSON', `无法解析 ${rel}: ${e.message}`, rel);
      return null;
    }
  };

  // —— 1. subjects.json（发布目录；v2 允许暂缺 audit/fm，但顺序必须是 7 学科的子序列） ——
  if (!cd.exists('subjects.json')) err('MISSING', '缺少 subjects.json');
  const subjFile = cd.subjects === null ? { ok: false, data: null } : addZod(SubjectsFileSchema, cd.subjects, 'subjects.json');
  let subjectMeta = [];
  let publishedSubjects = new Set();
  if (subjFile.ok) {
    subjectMeta = subjFile.data;
    const ids = subjectMeta.map((s) => s.id);
    const idxs = ids.map((id) => SUBJECT_IDS.indexOf(id));
    if (idxs.some((i) => i < 0)) err('SUBJECTS', `subjects.json 含未知学科：${ids.join(', ')}`, 'subjects.json');
    else if (new Set(ids).size !== ids.length || idxs.some((v, i) => i > 0 && v <= idxs[i - 1])) {
      err('SUBJECTS', `subjects.json 必须按 docs/08 §1.1 顺序列出学科且不重复，实际为 ${ids.join(', ')}（要求顺序：${SUBJECT_IDS.join(', ')}）`, 'subjects.json');
    }
    for (const s of subjectMeta) {
      if (SUBJECT_ROLE[s.id] && SUBJECT_ROLE[s.id] !== s.role) err('SUBJECTS', `学科 ${s.id} 的 role 应为 ${SUBJECT_ROLE[s.id]}，实际 ${s.role}`, 'subjects.json');
    }
    publishedSubjects = new Set(ids);
    summary.subjects = subjectMeta.length;
  }

  // —— 2. sources ——
  if (!cd.exists('sources/sources.json')) err('MISSING', '缺少 sources/sources.json', 'sources/sources.json');
  const srcFile = cd.sources === null ? { ok: false, data: null } : addZod(SourcesFileSchema, cd.sources, 'sources/sources.json');
  const sourceById = new Map();
  if (srcFile.ok) {
    for (const s of srcFile.data.sources) {
      if (sourceById.has(s.id)) err('SOURCE_ID', `sources.json 存在重复 sourceId: ${s.id}`, 'sources/sources.json');
      sourceById.set(s.id, s);
      if (!SRC_ID_RE.test(s.id)) err('SOURCE_ID', `sourceId 不符合 src.<机构>-<年份/版本>-<类型>: ${s.id}`, 'sources/sources.json');
      if (!/^\d{4}-\d{2}-\d{2}/.test(s.publishedAt)) err('SOURCE_DATE', `source ${s.id} 的 publishedAt 不是日期格式: ${s.publishedAt}`, 'sources/sources.json');
    }
  }

  // —— 3. synonyms ——
  if (!cd.exists('search/synonyms.json')) err('MISSING', '缺少 search/synonyms.json', 'search/synonyms.json');
  else if (cd.synonyms !== null) addZod(SynonymsFileSchema, cd.synonyms, 'search/synonyms.json');

  // —— 4. 发布目录：学科 index / KP / 题目 ——
  const allKpIds = new Map(); // 发布 KP: kpId -> {subject, file, record}
  const kpBySubject = new Map(SUBJECT_IDS.map((s) => [s, new Set()]));
  const publishKpFilesBySubject = cd.kpFilesBySubject;
  for (const sid of publishKpFilesBySubject.keys()) {
    if (!SUBJECT_IDS.includes(sid)) err('PATH', `kp 目录下出现未知学科目录: kp/${sid}`, `kp/${sid}`);
    else if (!publishedSubjects.has(sid)) err('PATH', `kp/${sid} 存在但 subjects.json 未列出该学科`, `kp/${sid}`);
  }
  for (const sid of cd.questionShardsBySubject.keys()) {
    if (!SUBJECT_IDS.includes(sid)) err('PATH', `questions 目录下出现未知学科目录: questions/${sid}`, `questions/${sid}`);
    else if (!publishedSubjects.has(sid)) err('PATH', `questions/${sid} 存在但 subjects.json 未列出该学科`, `questions/${sid}`);
  }

  const checkKpCommon = (kp, file) => {
    const m = KP_ID_RE.exec(kp.id);
    if (!m) err('KP_ID', `KP id 不符合 kp.<subject>.<slug>（slug 仅小写字母数字点）: ${kp.id}`, file);
    else if (m[1] !== kp.subject) err('KP_ID', `KP id 前缀学科 ${m[1]} 与 subject=${kp.subject} 不一致`, file);
    const dirSid = path.basename(path.dirname(file));
    if (kp.subject !== dirSid) err('KP_SUBJECT', `KP ${kp.id} 的 subject=${kp.subject} 与目录 ${dirSid} 不一致`, file);
    if (path.basename(file, '.json') !== kp.id) err('KP_PATH', `KP 文件名应与 id 一致: ${kp.id}`, file);
    if (kp.parentId !== null && kp.parentId === kp.id) err('KP_PARENT', `KP ${kp.id} 的 parentId 不能指向自身`, file);
    for (const s of kp.sources) {
      if (!sourceById.has(s.sourceId)) err('SOURCE_REF', `KP ${kp.id} 引用了不存在的 sourceId: ${s.sourceId}`, file);
      if (!s.locator || !s.locator.trim()) err('LOCATOR', `KP ${kp.id} 的 locator 为空`, file);
    }
    for (const q of kp.quotes || []) {
      if (!sourceById.has(q.sourceId)) err('SOURCE_REF', `KP ${kp.id} 的 quotes 引用了不存在的 sourceId: ${q.sourceId}`, file);
    }
    const vIds = new Set();
    for (const v of kp.examVariants || []) {
      if (vIds.has(v.id)) err('VARIANT_ID', `KP ${kp.id} 的 examVariants id 重复: ${v.id}`, file);
      vIds.add(v.id);
    }
    if (sourceById.size > 0) {
      const computed = confidenceFromItem(kp, 'kp', sourceById);
      const cmp = confidenceMatches(kp.confidence, computed);
      if (!cmp.ok) err('CONFIDENCE', `KP ${kp.id} 的 confidence 快照与 03 §7 重算不一致: ${cmp.detail}`, file);
      else if (kp.status === 'published' && computed.score < 0.65) warn('LOW_CONF', `KP ${kp.id} 为 published 但 score=${computed.score} < 0.65（不可入自动队列）`, file);
    }
  };

  const checkKpRecord = (kp, file) => {
    if (allKpIds.has(kp.id)) {
      err('DUP_ID', `KP id 重复: ${kp.id}（另见 ${allKpIds.get(kp.id).file}）`, file);
    }
    allKpIds.set(kp.id, { subject: kp.subject, file, record: kp });
    checkKpCommon(kp, file);
  };

  const indexChaptersBySubject = new Map();
  for (const sid of SUBJECT_IDS) {
    if (!publishedSubjects.has(sid)) continue;
    const idxPath = `subjects/${sid}/index.json`;
    const idx = cd.indexes.get(sid);
    if (!idx) {
      err('MISSING', `缺少 ${idxPath}`, idxPath);
      continue;
    }
    const parsed = addZod(SubjectIndexSchema, idx, idxPath);
    if (!parsed.ok) continue;
    if (parsed.data.subjectId !== sid) err('INDEX', `${idxPath} 的 subjectId 应为 ${sid}`, idxPath);
    const chIds = new Set();
    const listedKps = new Set();
    for (const ch of parsed.data.chapters) {
      if (chIds.has(ch.id)) err('INDEX', `学科 ${sid} 存在重复 chapterId: ${ch.id}`, idxPath);
      chIds.add(ch.id);
      for (const kpId of ch.kpIds) {
        if (listedKps.has(kpId)) err('INDEX', `学科 ${sid} 的 index 中 kpId 重复列出: ${kpId}`, idxPath);
        listedKps.add(kpId);
      }
    }
    indexChaptersBySubject.set(sid, { chapters: parsed.data.chapters, chIds, listedKps });
  }

  // 发布 KP 文件校验
  for (const [sid, list] of publishKpFilesBySubject) {
    if (!SUBJECT_IDS.includes(sid) || !publishedSubjects.has(sid)) continue;
    for (const f of list) {
      if (f.data === null) {
        if (!parseFailed(f.file)) err('JSON', `无法读取 KP 文件`, f.file);
        continue;
      }
      const parsed = addZod(KnowledgePointSchema, f.data, f.file);
      if (!parsed.ok) continue;
      checkKpRecord(parsed.data, f.file);
      kpBySubject.get(parsed.data.subject)?.add(parsed.data.id);
    }
  }

  // 发布 index ↔ KP 一致性
  for (const sid of SUBJECT_IDS) {
    if (!publishedSubjects.has(sid)) continue;
    const info = indexChaptersBySubject.get(sid);
    if (!info) continue;
    const subjKps = kpBySubject.get(sid);
    for (const kpId of info.listedKps) {
      const hit = allKpIds.get(kpId);
      if (!hit || hit.subject !== sid) err('INDEX_REF', `学科 ${sid} 的 index 引用了不存在的 KP: ${kpId}`, `subjects/${sid}/index.json`);
    }
    for (const kpId of subjKps) {
      if (!info.listedKps.has(kpId)) err('INDEX_OMIT', `KP ${kpId} 未被 subjects/${sid}/index.json 收录`, `subjects/${sid}/index.json`);
    }
    for (const kpId of subjKps) {
      const rec = allKpIds.get(kpId)?.record;
      if (!rec) continue;
      const ch = info.chapters.find((c) => c.id === rec.chapterId);
      if (!ch) err('CHAPTER_REF', `KP ${kpId} 的 chapterId=${rec.chapterId} 不在 index.chapters 中`, allKpIds.get(kpId).file);
      else if (!ch.kpIds.includes(kpId)) err('CHAPTER_REF', `KP ${kpId} 未被其 chapterId=${rec.chapterId} 的 kpIds 收录`, allKpIds.get(kpId).file);
    }
  }

  // —— 5. staging 待合入包（v2） ——
  const stagingRoot = path.join(root, 'staging');
  const stagingSubjects = [];
  const stagingKps = new Map(); // kpId -> {subject, file, record}
  const stagingKpIdsBySubject = new Map(SUBJECT_IDS.map((s) => [s, new Set()]));
  const stagingIndexes = new Map();
  const stagingQuestionShards = new Map(); // sid -> [{file, data}]
  const stagingOutlineBySubject = new Map();
  const stagingDirNames = fs.existsSync(stagingRoot)
    ? fs.readdirSync(stagingRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
    : [];
  for (const name of stagingDirNames) {
    if (name === '_meta' || name === '教辅') continue;
    if (SUBJECT_IDS.includes(name)) stagingSubjects.push(name);
    else err('PATH', `staging/ 下出现未知学科目录: staging/${name}`, `staging/${name}`);
  }
  for (const sid of stagingSubjects) {
    const base = `staging/${sid}`;
    const kpDir = path.join(root, base, 'kp');
    const kpList = [];
    if (fs.existsSync(kpDir)) {
      for (const fn of fs.readdirSync(kpDir).sort()) {
        if (!fn.endsWith('.json')) {
          err('PATH', `${base}/kp 只允许 <kpId>.json: ${fn}`, `${base}/kp/${fn}`);
          continue;
        }
        const rel = `${base}/kp/${fn}`;
        const data = readAt(rel);
        if (data === null) continue;
        const parsed = addZod(KnowledgePointSchema, data, rel);
        if (!parsed.ok) continue;
        const kp = parsed.data;
        if (stagingKps.has(kp.id)) err('DUP_ID', `staging KP id 重复: ${kp.id}（另见 ${stagingKps.get(kp.id).file}）`, rel);
        stagingKps.set(kp.id, { subject: kp.subject, file: rel, record: kp });
        stagingKpIdsBySubject.get(kp.subject)?.add(kp.id);
        kpList.push(kp);
        checkKpCommon(kp, rel);
      }
    }
    // staging index
    const idxRel = `${base}/index.json`;
    if (!fs.existsSync(path.join(root, idxRel))) err('MISSING', `staging 包缺少 index.json: ${idxRel}`, idxRel);
    else {
      const data = readAt(idxRel);
      if (data !== null) {
        const parsed = addZod(SubjectIndexSchema, data, idxRel);
        if (parsed.ok) {
          if (parsed.data.subjectId !== sid) err('INDEX', `${idxRel} 的 subjectId 应为 ${sid}`, idxRel);
          const seen = new Set();
          for (const ch of parsed.data.chapters) {
            if (seen.has(ch.id)) err('INDEX', `${idxRel} 存在重复 chapterId: ${ch.id}`, idxRel);
            seen.add(ch.id);
          }
          stagingIndexes.set(sid, parsed.data);
        }
      }
    }
    // staging outline（该学科子集，须与根 outline 一致）
    const outRel = `${base}/outline.json`;
    if (fs.existsSync(path.join(root, outRel))) {
      const data = readAt(outRel);
      if (data !== null) stagingOutlineBySubject.set(sid, data);
    }
    // staging questions
    const qDir = path.join(root, base, 'questions');
    const shards = [];
    if (fs.existsSync(qDir)) {
      for (const fn of fs.readdirSync(qDir).sort()) {
        if (!fn.endsWith('.json')) {
          err('PATH', `${base}/questions 只允许 YYYY-MM.json: ${fn}`, `${base}/questions/${fn}`);
          continue;
        }
        const rel = `${base}/questions/${fn}`;
        const data = readAt(rel);
        shards.push({ file: rel, data });
      }
    }
    stagingQuestionShards.set(sid, shards);
  }

  // 发布题目校验 + staging 题目校验共用
  const questionIds = new Map(); // qid -> file
  let publishedQuestionCount = 0;
  let stagingQuestionCount = 0;
  const checkQuestion = (q, sh, label, sid, fileMonth, seqSeen, unionOf) => {
    const qm = Q_ID_RE.exec(q.id);
    if (!qm) {
      err('Q_ID', `题目 id 不符合 q.<subject>.<YYYYMM>.<4位序号>: ${q.id}`, label);
    } else {
      if (qm[1] !== q.subject) err('Q_ID', `题目 id 学科 ${qm[1]} 与 subject=${q.subject} 不一致: ${q.id}`, label);
      if (qm[1] !== sid) err('Q_SUBJECT', `题目 ${q.id} 的 subject=${q.subject} 与文件目录 ${sid} 不一致`, label);
      if (`${qm[2]}${qm[3]}` !== fileMonth) err('Q_ID', `题目 id 月份 ${qm[2]}${qm[3]} 与分片文件月份 ${fileMonth} 不一致: ${q.id}`, label);
      if (seqSeen.has(qm[4])) err('DUP_ID', `分片 ${sh.file} 内题目序号重复: ${qm[4]}`, label);
      seqSeen.add(qm[4]);
    }
    if (questionIds.has(q.id)) err('DUP_ID', `题目 id 重复: ${q.id}（另见 ${questionIds.get(q.id)}）`, label);
    questionIds.set(q.id, label);
    for (const kid of q.kpIds) {
      const hit = unionOf.get(kid);
      if (!hit) err('KP_REF', `题目 ${q.id} 引用了不存在的 kpId: ${kid}`, label);
      else if (hit.subject !== q.subject) err('KP_REF', `题目 ${q.id}(subject=${q.subject}) 引用了其他学科的 KP: ${kid}`, label);
    }
    if (q.subject === 'comprehensive') err('COMPREHENSIVE_Q', `comprehensive 为 system 学科，不应有题目: ${q.id}`, label);
    const optKeys = q.options.map((o) => o.key);
    if (new Set(optKeys).size !== optKeys.length) err('OPTION_KEY', `题目 ${q.id} options key 重复: ${optKeys.join(',')}`, label);
    const keySet = new Set(optKeys);
    if (new Set(q.answer).size !== q.answer.length) err('ANSWER', `题目 ${q.id} answer 有重复项`, label);
    for (const a of q.answer) if (!keySet.has(a)) err('ANSWER', `题目 ${q.id} answer 含不存在的选项 key: ${a}`, label);
    if (q.type === 'single' && q.answer.length !== 1) err('ANSWER', `单选题 ${q.id} 必须恰有 1 个答案，实际 ${q.answer.length}`, label);
    if (q.type === 'multiple' && q.answer.length < 1) err('ANSWER', `多选题 ${q.id} 至少 1 个答案`, label);
    if (q.type === 'judge') {
      const texts = q.options.map((o) => o.text).join('|');
      if (q.options.length !== 2 || texts !== '正确|错误') err('ANSWER', `判断题 ${q.id} options 必须为 正确/错误`, label);
      if (q.answer.length !== 1 || !['A', 'B'].includes(q.answer[0])) err('ANSWER', `判断题 ${q.id} answer 必须为 A 或 B 之一`, label);
    }
    for (const s of q.sources) {
      if (!sourceById.has(s.sourceId)) err('SOURCE_REF', `题目 ${q.id} 引用了不存在的 sourceId: ${s.sourceId}`, label);
      if (!s.locator || !s.locator.trim()) err('LOCATOR', `题目 ${q.id} 的 locator 为空`, label);
    }
    if (sourceById.size > 0) {
      const computed = confidenceFromItem(q, 'question', sourceById);
      const cmp = confidenceMatches(q.confidence, computed);
      if (!cmp.ok) err('CONFIDENCE', `题目 ${q.id} 的 confidence 快照与 03 §7 重算不一致: ${cmp.detail}`, label);
      else if (q.status === 'published' && computed.score < 0.65) warn('LOW_CONF', `题目 ${q.id} 为 published 但 score=${computed.score} < 0.65（不可入自动队列）`, label);
    }
  };

  // 发布题目（kp 引用可指向 发布 ∪ staging 的 KP）
  const unionForPublished = new Map([...allKpIds].map(([id, v]) => [id, { subject: v.subject }]));
  for (const [id, v] of stagingKps) if (!unionForPublished.has(id)) unionForPublished.set(id, { subject: v.subject });
  for (const [sid, shards] of cd.questionShardsBySubject) {
    if (!SUBJECT_IDS.includes(sid) || !publishedSubjects.has(sid)) continue;
    for (const sh of shards) {
      const m = MONTH_FILE_RE.exec(path.basename(sh.file));
      const fileMonth = m ? `${m[1]}${m[2]}` : null;
      if (!fileMonth) {
        err('Q_PATH', `题目分片文件名应为 YYYY-MM.json: ${sh.file}`, sh.file);
        continue;
      }
      if (sh.data === null) {
        err('JSON', `题目分片无法解析`, sh.file);
        continue;
      }
      if (!Array.isArray(sh.data)) {
        err('SCHEMA', `${sh.file} 顶层应为题目数组（QuestionDTO[]）`, sh.file);
        continue;
      }
      if (sh.data.length > 300) err('SHARD_SIZE', `${sh.file} 含 ${sh.data.length} 题，超过每片 300 上限`, sh.file);
      const seqSeen = new Set();
      for (let i = 0; i < sh.data.length; i++) {
        const label = `${sh.file}#${i + 1}`;
        const parsed = addZod(QuestionSchema, sh.data[i], label);
        if (!parsed.ok) continue;
        checkQuestion(parsed.data, sh, label, sid, fileMonth, seqSeen, unionForPublished);
        publishedQuestionCount++;
        if (parsed.data.status === 'published' && (parsed.data.confidence?.score ?? 0) >= 0.65) summary.eligibleQuestions++;
      }
    }
  }

  // staging 题目（kp 引用指向 发布 ∪ staging）
  for (const sid of stagingSubjects) {
    const shards = stagingQuestionShards.get(sid) || [];
    for (const sh of shards) {
      const m = MONTH_FILE_RE.exec(path.basename(sh.file));
      const fileMonth = m ? `${m[1]}${m[2]}` : null;
      if (!fileMonth) {
        err('Q_PATH', `题目分片文件名应为 YYYY-MM.json: ${sh.file}`, sh.file);
        continue;
      }
      if (sh.data === null) continue;
      if (!Array.isArray(sh.data)) {
        err('SCHEMA', `${sh.file} 顶层应为题目数组（QuestionDTO[]）`, sh.file);
        continue;
      }
      if (sh.data.length > 300) err('SHARD_SIZE', `${sh.file} 含 ${sh.data.length} 题，超过每片 300 上限`, sh.file);
      const seqSeen = new Set();
      for (let i = 0; i < sh.data.length; i++) {
        const label = `${sh.file}#${i + 1}`;
        const parsed = addZod(QuestionSchema, sh.data[i], label);
        if (!parsed.ok) continue;
        checkQuestion(parsed.data, sh, label, sid, fileMonth, seqSeen, unionForPublished);
        stagingQuestionCount++;
      }
    }
  }

  // —— 6. outline.json（v2，根） ——
  let outlineData = null;
  let outlineBySubject = new Map();
  if (!cd.exists('outline.json')) {
    err('MISSING', '缺少 outline.json（docs/08 §1.3）', 'outline.json');
  } else if (cd.outline !== null) {
    const parsed = addZod(OutlineFileSchema, cd.outline, 'outline.json');
    if (parsed.ok) {
      outlineData = parsed.data;
      for (const s of outlineData.subjects) {
        if (outlineBySubject.has(s.id)) err('OUTLINE', `outline.json 学科重复: ${s.id}`, 'outline.json');
        outlineBySubject.set(s.id, s);
      }
      for (const id of SUBJECT_IDS) if (!outlineBySubject.has(id)) err('OUTLINE', `outline.json 缺学科: ${id}`, 'outline.json');
      for (const s of outlineData.subjects) {
        if (!SUBJECT_IDS.includes(s.id)) err('OUTLINE', `outline.json 含未知学科: ${s.id}`, 'outline.json');
        const chIds = new Set();
        const secIds = new Set();
        const topicIds = new Set();
        for (const ch of s.chapters) {
          if (chIds.has(ch.id)) err('OUTLINE', `outline ${s.id} 重复 chapterId: ${ch.id}`, 'outline.json');
          chIds.add(ch.id);
          for (const sec of ch.sections) {
            const fullSec = secIds.has(sec.id);
            if (fullSec) err('OUTLINE', `outline ${s.id} 重复 sectionId: ${sec.id}`, 'outline.json');
            secIds.add(sec.id);
            for (const t of sec.topics) {
              if (topicIds.has(t.id)) err('OUTLINE', `outline ${s.id} 重复 topicId: ${t.id}`, 'outline.json');
              topicIds.add(t.id);
              summary.outlineTopics++;
              const hit = unionForPublished.get(t.kpId);
              if (!hit) {
                err('OUTLINE_KP_MISSING', `outline 考点 ${t.id}「${t.title}」的 kpId 不存在: ${t.kpId}`, 'outline.json');
              } else {
                summary.outlineTopicsWithKp++;
                if (hit.subject !== s.id) err('OUTLINE', `outline 考点 ${t.id} 的 kpId 学科(${hit.subject})与学科 ${s.id} 不一致`, 'outline.json');
              }
              if (!KP_ID_RE.test(t.kpId)) err('OUTLINE', `outline 考点 ${t.id} 的 kpId 格式非法: ${t.kpId}`, 'outline.json');
            }
          }
        }
      }
      // 会计学：每个考点均有 KP + 借贷记账法
      const acc = outlineBySubject.get('accounting');
      if (acc) {
        let missing = 0;
        for (const ch of acc.chapters) for (const sec of ch.sections) for (const t of sec.topics) if (!unionForPublished.has(t.kpId)) missing++;
        if (missing > 0) err('OUTLINE_ACCOUNTING', `会计学有 ${missing} 个考点没有对应 KP`, 'outline.json');
        const kpRec = (id) => allKpIds.get(id)?.record || stagingKps.get(id)?.record || null;
        const allAcc = [...new Set(acc.chapters.flatMap((c) => c.sections.flatMap((x) => x.topics.map((t) => t.kpId))))];
        const hasJiedai = allAcc.some((id) => {
          const k = kpRec(id);
          if (!k) return false;
          return /借贷记账法/.test(k.title) || (k.aliases || []).includes('借贷记账法');
        });
        if (!hasJiedai) err('JIEDAI', '会计学 KP 中找不到「借贷记账法」（title 或 aliases 须含）', 'outline.json');
      }
    }
  }

  // —— 7. staging 质量闸 + 关系/章节/大纲引用 ——
  const unionKp = (id) => allKpIds.get(id) || stagingKps.get(id) || null;
  const allKpsForRel = [...allKpIds.values(), ...stagingKps.values()];
  let relChecked = 0;
  for (const v of allKpsForRel) {
    for (const r of v.record.relations || []) {
      relChecked++;
      if (!unionForPublished.has(r.target)) err('RELATION_REF', `KP ${v.record.id} 的 relations.target 不存在: ${r.target}`, v.file);
      else if (r.target === v.record.id) err('RELATION_REF', `KP ${v.record.id} 的 relations.target 指向自身`, v.file);
    }
  }
  void relChecked;

  let stagingQuotesMissing = 0;
  for (const sid of stagingSubjects) {
    const outSubj = outlineBySubject.get(sid) || null;
    const secIds = new Set();
    if (outSubj) for (const ch of outSubj.chapters) for (const sec of ch.sections) secIds.add(sec.id);
    // staging outline 与根 outline 子集一致
    if (stagingOutlineBySubject.has(sid)) {
      const so = stagingOutlineBySubject.get(sid);
      if (outSubj && JSON.stringify(so) !== JSON.stringify(outSubj)) {
        err('STAGING_OUTLINE', `staging/${sid}/outline.json 与根 outline.json 的 ${sid} 子集不一致（请重跑 build-staging.mjs）`, `staging/${sid}/outline.json`);
      }
    }
    const idx = stagingIndexes.get(sid) || null;
    const idxListed = new Set();
    const idxChapterIds = new Set();
    if (idx) {
      for (const ch of idx.chapters) {
        idxChapterIds.add(ch.id);
        for (const kpId of ch.kpIds) {
          if (idxListed.has(kpId)) err('INDEX', `staging/${sid}/index.json 中 kpId 重复列出: ${kpId}`, `staging/${sid}/index.json`);
          idxListed.add(kpId);
        }
      }
    }
    const subjKps = stagingKpIdsBySubject.get(sid) || new Set();
    if (idx) {
      for (const kpId of idxListed) if (!subjKps.has(kpId)) err('INDEX_REF', `staging/${sid}/index.json 引用了不存在的 staging KP: ${kpId}`, `staging/${sid}/index.json`);
      for (const kpId of subjKps) if (!idxListed.has(kpId)) err('INDEX_OMIT', `staging KP ${kpId} 未被 staging/${sid}/index.json 收录`, `staging/${sid}/index.json`);
    }
    for (const kpId of subjKps) {
      const rec = stagingKps.get(kpId)?.record;
      if (!rec) continue;
      const file = stagingKps.get(kpId).file;
      // 质量闸（docs/08 §2）
      if ((rec.aliases || []).length < 1) err('V2_ALIASES', `staging KP ${kpId} 缺少 aliases（≥1）`, file);
      if (rec.blocks.length < 2) err('V2_BLOCKS', `staging KP ${kpId} 的 blocks 少于 2 个`, file);
      if ((rec.examVariants || []).length < 2) err('V2_VARIANTS', `staging KP ${kpId} 的 examVariants 少于 2 个`, file);
      if ((rec.examples || []).length < 1) err('V2_EXAMPLES', `staging KP ${kpId} 缺少 examples（≥1）`, file);
      if ((rec.relations || []).length < 1) err('V2_RELATIONS', `staging KP ${kpId} 缺少 relations（≥1）`, file);
      if (rec.sources.length < 1) err('V2_SOURCES', `staging KP ${kpId} 缺少 sources（≥1）`, file);
      if (!rec.sectionId) err('V2_SECTION', `staging KP ${kpId} 的 sectionId 为空（新标准要求）`, file);
      else if (!secIds.has(rec.sectionId)) err('SECTION_REF', `staging KP ${kpId} 的 sectionId=${rec.sectionId} 不在 ${sid} 的 outline sections 中`, file);
      if (rec.status !== 'published') err('V2_STATUS', `staging KP ${kpId} 的 status 应为 published（待确认包内），实际 ${rec.status}`, file);
      if (sourceById.size > 0) {
        const computed = confidenceFromItem(rec, 'kp', sourceById);
        if (computed.score < 0.65) err('V2_CONF', `staging KP ${kpId} 的 score=${computed.score} < 0.65（不可入自动队列）`, file);
      }
      if ((rec.quotes || []).length < 1) stagingQuotesMissing++;
      if (idx) {
        const ch = idx.chapters.find((c) => c.id === rec.chapterId);
        if (!ch) err('CHAPTER_REF', `staging KP ${kpId} 的 chapterId=${rec.chapterId} 不在 staging/${sid}/index.json 中`, file);
        else if (!ch.kpIds.includes(kpId)) err('CHAPTER_REF', `staging KP ${kpId} 未被其 chapterId=${rec.chapterId} 的 kpIds 收录`, file);
      }
      if (outSubj) {
        const chKnown = outSubj.chapters.some((c) => c.id === rec.chapterId);
        if (chKnown && idxChapterIds.size && !idxChapterIds.has(rec.chapterId)) err('CHAPTER_REF', `staging KP ${kpId} 的 chapterId=${rec.chapterId} 在 outline 中存在但不在 staging index`, file);
      }
    }
    void idxChapterIds;
  }
  if (stagingQuotesMissing > 0) {
    warn('V2_QUOTES', `staging 有 ${stagingQuotesMissing} 个 KP 的 quotes 为空（docs/08 §2：确无原文摘录时允许，但 sources 必填已校验）`);
  }

  // —— 8. monitor/queue.json ——
  if (!cd.exists('monitor/queue.json')) {
    err('MISSING', '缺少 monitor/queue.json', 'monitor/queue.json');
  } else if (cd.queue !== null) {
    const qp = addZod(MonitorQueueSchema, cd.queue, 'monitor/queue.json');
    if (qp.ok) {
      const seen = new Set();
      for (const it of qp.data.items) {
        if (!sourceById.has(it.sourceId)) err('QUEUE_SRC', `queue 条目 ${it.id} 的 sourceId 不存在: ${it.sourceId}`, 'monitor/queue.json');
        for (const kid of it.affectedKpIds) {
          if (!unionForPublished.has(kid)) err('QUEUE_KP', `queue 条目 ${it.id} 的 affectedKpIds 含不存在的 KP: ${kid}`, 'monitor/queue.json');
        }
        if (seen.has(it.id)) err('DUP_ID', `queue 条目 id 重复: ${it.id}`, 'monitor/queue.json');
        seen.add(it.id);
      }
    }
  }

  // —— 9. kb/ 站内快照（v2，docs/08 §1.4 / §5.4） ——
  const kbDir = path.join(root, 'kb');
  if (fs.existsSync(kbDir)) {
    if (!cd.exists('kb/index.json')) err('MISSING', '缺少 kb/index.json', 'kb/index.json');
    else if (cd.kbIndex !== null) {
      const parsed = addZod(KbIndexSchema, cd.kbIndex, 'kb/index.json');
      if (parsed.ok) {
        const kbSrc = new Set();
        for (const s of parsed.data.sources) {
          if (kbSrc.has(s.id)) err('KB_SRC', `kb/index.json sources 重复 id: ${s.id}`, 'kb/index.json');
          kbSrc.add(s.id);
        }
        const listedDoc = new Map();
        for (const d of parsed.data.docs) {
          if (listedDoc.has(d.docId)) err('KB_DOC', `kb/index.json docs 重复 docId: ${d.docId}`, 'kb/index.json');
          listedDoc.set(d.docId, d);
          if (!kbSrc.has(d.sourceId)) err('KB_DOC', `kb/index.json doc ${d.docId} 的 sourceId 不在 sources 中: ${d.sourceId}`, 'kb/index.json');
          const f = cd.kbDocFiles.find((x) => x.docId === d.docId);
          if (!f) {
            err('KB_DOC', `kb/index.json 列出的 doc 缺少文件: kb/docs/${d.docId}.json`, 'kb/index.json');
            continue;
          }
          if (f.data === null) continue;
          const dp = addZod(KbDocSchema, f.data, f.file);
          if (!dp.ok) continue;
          const doc = dp.data;
          if (doc.docId !== d.docId) err('KB_DOC', `${f.file} 的 docId=${doc.docId} 与文件名/索引 ${d.docId} 不一致`, f.file);
          if (doc.sourceId !== d.sourceId) err('KB_DOC', `${f.file} 的 sourceId=${doc.sourceId} 与索引 ${d.sourceId} 不一致`, f.file);
          const buf = fs.readFileSync(path.join(root, f.file));
          if (buf.length !== d.bytes) err('KB_DOC', `${f.file} bytes=${buf.length} 与索引 ${d.bytes} 不一致`, f.file);
          if (sha256Hex(buf) !== d.sha256) err('KB_DOC', `${f.file} sha256 与索引不一致`, f.file);
          if (doc.text.length > KB_TEXT_MAX) err('KB_DOC', `${f.file} text 长度 ${doc.text.length} 超过 ${KB_TEXT_MAX} 字符上限`, f.file);
          const srcEntry = parsed.data.sources.find((s) => s.id === doc.sourceId);
          if (srcEntry && srcEntry.docId !== doc.docId) err('KB_DOC', `kb/index.json source ${srcEntry.id} 的 docId(${srcEntry.docId}) 与 doc ${doc.docId} 不一致`, 'kb/index.json');
        }
        for (const f of cd.kbDocFiles) {
          if (!listedDoc.has(f.docId)) err('KB_DOC', `kb/docs/${f.docId}.json 未被 kb/index.json 列出`, f.file);
        }
      }
    }
    if (!fs.existsSync(path.join(root, 'kb', 'changelog.md'))) err('MISSING', '缺少 kb/changelog.md', 'kb/changelog.md');
    summary.kbDocs = cd.kbDocFiles.length;
  }

  // —— 10. 目录洁净性（kp/ questions/ subjects/ 仅允许规定路径） ——
  for (const sub of ['kp', 'questions', 'subjects']) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (!ent.isDirectory()) {
        err('PATH', `${sub}/ 根下不允许直接放文件: ${toPosix(path.relative(root, p))}`, toPosix(path.relative(root, p)));
        continue;
      }
      for (const ent2 of fs.readdirSync(p, { withFileTypes: true })) {
        const p2 = path.join(p, ent2.name);
        const rel = toPosix(path.relative(root, p2));
        if (sub === 'subjects') {
          if (!ent2.isFile() || ent2.name !== 'index.json') err('PATH', `subjects/${ent.name}/ 只允许 index.json: ${rel}`, rel);
        } else if (sub === 'kp') {
          if (!ent2.isFile() || !ent2.name.endsWith('.json')) err('PATH', `kp/${ent.name}/ 只允许 <kpId>.json: ${rel}`, rel);
        } else if (sub === 'questions') {
          if (!ent2.isFile() || !MONTH_FILE_RE.test(ent2.name)) err('PATH', `questions/${ent.name}/ 只允许 YYYY-MM.json: ${rel}`, rel);
        }
      }
    }
  }

  // —— 11. manifest（计数 + revision 可复现；内容不一致仅警告，提示重建） ——
  if (cd.exists('manifest.json')) {
    let mf = null;
    try {
      mf = readJson(path.join(root, 'manifest.json'));
    } catch (e) {
      err('SCHEMA', `manifest.json 无法解析: ${e.message}`, 'manifest.json');
    }
    if (mf !== null) {
      const parsed = addZod(ManifestSchema, mf, 'manifest.json');
      if (parsed.ok) {
        const files = listManifestFiles(root);
        const entries = files.map((f) => {
          const buf = fs.readFileSync(path.join(root, f.path));
          return { path: f.path, sha256: sha256Hex(buf), bytes: buf.length };
        });
        const rev = computeRevision(entries);
        const sameFiles = JSON.stringify(entries) === JSON.stringify(parsed.data.files);
        if (
          parsed.data.revision !== rev ||
          !sameFiles ||
          parsed.data.counts.subjects !== summary.subjects ||
          parsed.data.counts.kps !== allKpIds.size ||
          parsed.data.counts.questions !== publishedQuestionCount
        ) {
          warn('MANIFEST_STALE', `manifest.json 与当前内容不一致（revision=${parsed.data.revision}, 当前=${rev}），请运行 build-manifest.mjs`, 'manifest.json');
        }
        if (!entries.some((e) => e.path === 'outline.json')) err('MANIFEST_OUTLINE', 'manifest.files 必须包含 outline.json', 'manifest.json');
        if (fs.existsSync(kbDir)) {
          if (!entries.some((e) => e.path === 'kb/index.json')) err('MANIFEST_KB', 'manifest.files 必须包含 kb/index.json', 'manifest.json');
          for (const f of cd.kbDocFiles) if (!entries.some((e) => e.path === f.file)) err('MANIFEST_KB', `manifest.files 缺少 ${f.file}`, 'manifest.json');
        }
      }
    }
  }

  summary.kps = allKpIds.size;
  summary.questions = publishedQuestionCount;
  summary.stagingKps = stagingKps.size;
  summary.stagingQuestions = stagingQuestionCount;
  // eligibleKps（发布 + staging 的 published 且 score≥0.65）
  let eligKps = 0;
  for (const v of allKpIds.values()) if (v.record.status === 'published' && (v.record.confidence?.score ?? 0) >= 0.65 && v.record.sources.length > 0) eligKps++;
  for (const v of stagingKps.values()) if (v.record.status === 'published' && (v.record.confidence?.score ?? 0) >= 0.65 && v.record.sources.length > 0) eligKps++;
  summary.eligibleKps = eligKps;

  return { errors, warnings, summary };
}

async function main() {
  const args = parseArgs();
  const root = resolveRoot(args);
  const { errors, warnings, summary } = await validateContent(root, args);
  const printWarnings = !args['quiet-warnings'];

  if (args.json) {
    console.log(JSON.stringify({ root, ok: errors.length === 0, summary, errors, warnings: printWarnings ? warnings : [] }, null, 2));
  } else {
    console.log(`validate-content · ${root}`);
    console.log(`  published: subjects=${summary.subjects} kps=${summary.kps} questions=${summary.questions}`);
    console.log(`  staging:   kps=${summary.stagingKps} questions=${summary.stagingQuestions}  outline topics=${summary.outlineTopics} (有 KP ${summary.outlineTopicsWithKp})  kb docs=${summary.kbDocs}`);
    console.log(`  eligible:  kps=${summary.eligibleKps} questions=${summary.eligibleQuestions}（published 且 score≥0.65）`);
    if (printWarnings && warnings.length) {
      console.log(`\n⚠ 警告 ${warnings.length} 条:`);
      for (const w of warnings.slice(0, 50)) console.log(`  [${w.code}] ${w.message}${w.file ? ` (${w.file})` : ''}`);
      if (warnings.length > 50) console.log(`  … 其余 ${warnings.length - 50} 条省略`);
    }
    if (errors.length) {
      console.log(`\n✗ 错误 ${errors.length} 条:`);
      for (const e of errors.slice(0, 80)) console.log(`  [${e.code}] ${e.message}${e.file ? ` (${e.file})` : ''}`);
      if (errors.length > 80) console.log(`  … 其余 ${errors.length - 80} 条省略`);
      console.log('\nvalidate-content: FAILED');
    } else {
      console.log(`\n✓ validate-content: 0 错误${warnings.length ? `（${warnings.length} 条警告）` : ''}`);
    }
  }
  process.exit(errors.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
