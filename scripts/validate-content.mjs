#!/usr/bin/env node
// scripts/validate-content.mjs
// 用法:
//   node scripts/validate-content.mjs [--root <内容仓库目录>] [--json] [--quiet-warnings]
// 退出码: 0 = 无错误; 1 = 存在错误。
// 校验内容（04 §2 / §3 / §4）：
//   - zod schema: subjects.json、subjects/<id>/index.json、kp/**、questions/**、sources、synonyms、monitor/queue.json（manifest 若存在）
//   - ID 规则与全局唯一: kp.<subject>.<slug>（slug 仅小写字母数字点）、q.<subject>.<YYYYMM>.<4位序号>、src.<机构>-<版本>-<类型>
//   - 引用完整性: kpIds 存在且同科；sources[].sourceId 在 sources/sources.json 中存在；chapterId 在学科 index 中；index.kpIds 与 kp 文件一一对应
//   - 题目答案合法性: options key 唯一；single 恰 1 个答案且 key 存在；multiple ≥1 个且 key 存在；judge 固定「正确/错误」单选
//   - confidence 用 03 §7 公式重算并与快照比对（computedAt 作为 now）
//   - 警告: status=published 但 score<0.65；manifest 过期（内容改后未重建）；comprehensive 出现题目计错误
// 说明: 不修改任何文件。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONTENT_SCHEMA_VERSION,
  SUBJECT_IDS,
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

const SUBJECT_ROLE = {
  accounting: 'main',
  tax: 'branch',
  law: 'branch',
  'strategy-risk': 'branch',
  comprehensive: 'system',
};
const Q_ID_RE = /^q\.(accounting|tax|law|strategy-risk|comprehensive)\.(\d{4})(\d{2})\.(\d{4})$/;
const KP_ID_RE = /^kp\.(accounting|tax|law|strategy-risk|comprehensive)\.([a-z0-9]+(?:\.[a-z0-9]+)*)$/;
const SRC_ID_RE = /^src\.[a-z0-9]+(?:-[a-z0-9]+)+$/;
const MONTH_FILE_RE = /^(\d{4})-(\d{2})\.json$/;

function fmtIssue(issue) {
  const p = issue.path && issue.path.length ? issue.path.join('.') : '(root)';
  return `${p}: ${issue.message}`;
}

export async function validateContent(root, opts = {}) {
  const { KnowledgePointSchema, QuestionSchema, SubjectsFileSchema, SubjectIndexSchema, SourcesFileSchema, SynonymsFileSchema, MonitorQueueSchema, ManifestSchema } =
    await getContracts();

  const errors = [];
  const warnings = [];
  const err = (code, message, file = '') => errors.push({ code, message, file });
  const warn = (code, message, file = '') => warnings.push({ code, message, file });
  const summary = { subjects: 0, kps: 0, questions: 0, eligibleKps: 0, eligibleQuestions: 0 };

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

  // —— 1. subjects.json ——
  if (!cd.exists('subjects.json')) err('MISSING', '缺少 subjects.json');
  const subjFile = cd.subjects === null ? { ok: false, data: null } : addZod(SubjectsFileSchema, cd.subjects, 'subjects.json');
  let subjectMeta = [];
  if (subjFile.ok) {
    subjectMeta = subjFile.data;
    const ids = subjectMeta.map((s) => s.id);
    if (ids.length !== SUBJECT_IDS.length || ids.some((id, i) => id !== SUBJECT_IDS[i])) {
      err('SUBJECTS', `subjects.json 必须恰好按序包含 ${SUBJECT_IDS.join(', ')}，实际为 ${ids.join(', ')}`, 'subjects.json');
    }
    for (const s of subjectMeta) {
      if (SUBJECT_ROLE[s.id] && SUBJECT_ROLE[s.id] !== s.role) err('SUBJECTS', `学科 ${s.id} 的 role 应为 ${SUBJECT_ROLE[s.id]}，实际 ${s.role}`, 'subjects.json');
    }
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
  else if (cd.synonyms === null) {
    // 解析错误已由 parseErrors 记录
  } else addZod(SynonymsFileSchema, cd.synonyms, 'search/synonyms.json');

  // —— 4. 学科 index 与 KP / 题目文件 ——
  const allKpIds = new Map(); // kpId -> {subject, file, record}
  const kpBySubject = new Map(SUBJECT_IDS.map((s) => [s, new Set()]));
  const indexChaptersBySubject = new Map();
  for (const sid of SUBJECT_IDS) {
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

  // KP 文件校验
  for (const [sid, list] of cd.kpFilesBySubject) {
    for (const f of list) {
      if (f.data === null) {
        if (!parseFailed(f.file)) err('JSON', `无法读取 KP 文件`, f.file);
        continue;
      }
      if (!SUBJECT_IDS.includes(sid)) {
        err('PATH', `kp 目录下出现未知学科目录: kp/${sid}`, f.file);
        continue;
      }
      const parsed = addZod(KnowledgePointSchema, f.data, f.file);
      if (!parsed.ok) continue;
      const kp = parsed.data;
      if (allKpIds.has(kp.id)) {
        err('DUP_ID', `KP id 重复: ${kp.id}（另见 ${allKpIds.get(kp.id).file}）`, f.file);
      }
      allKpIds.set(kp.id, { subject: kp.subject, file: f.file, record: kp });
      const m = KP_ID_RE.exec(kp.id);
      if (!m) err('KP_ID', `KP id 不符合 kp.<subject>.<slug>（slug 仅小写字母数字点）: ${kp.id}`, f.file);
      else if (m[1] !== kp.subject) err('KP_ID', `KP id 前缀学科 ${m[1]} 与 subject=${kp.subject} 不一致`, f.file);
      if (kp.subject !== sid) err('KP_SUBJECT', `KP ${kp.id} 的 subject=${kp.subject} 与目录 ${sid} 不一致`, f.file);
      if (path.basename(f.file, '.json') !== kp.id) err('KP_PATH', `KP 文件名应与 id 一致: ${kp.id}`, f.file);
      if (kp.parentId !== null) {
        if (kp.parentId === kp.id) err('KP_PARENT', `KP ${kp.id} 的 parentId 不能指向自身`, f.file);
      }
      // sources 引用
      for (const s of kp.sources) {
        if (!sourceById.has(s.sourceId)) err('SOURCE_REF', `KP ${kp.id} 引用了不存在的 sourceId: ${s.sourceId}`, f.file);
        if (!s.locator || !s.locator.trim()) err('LOCATOR', `KP ${kp.id} 的 locator 为空`, f.file);
      }
      // confidence 重算
      if (sourceById.size > 0) {
        const computed = confidenceFromItem(kp, 'kp', sourceById);
        const cmp = confidenceMatches(kp.confidence, computed);
        if (!cmp.ok) err('CONFIDENCE', `KP ${kp.id} 的 confidence 快照与 03 §7 重算不一致: ${cmp.detail}`, f.file);
        else if (kp.status === 'published' && computed.score < 0.65) warn('LOW_CONF', `KP ${kp.id} 为 published 但 score=${computed.score} < 0.65（不可入自动队列）`, f.file);
        if (kp.status === 'published' && computed.score >= 0.65 && kp.sources.length > 0) summary.eligibleKps++;
      }
      kpBySubject.get(kp.subject)?.add(kp.id);
    }
  }

  // 索引 ↔ KP 一致性
  for (const sid of SUBJECT_IDS) {
    const info = indexChaptersBySubject.get(sid);
    if (!info) continue;
    const subjKps = kpBySubject.get(sid);
    for (const kpId of info.listedKps) {
      if (!subjKps.has(kpId)) err('INDEX_REF', `学科 ${sid} 的 index 引用了不存在的 KP: ${kpId}`, `subjects/${sid}/index.json`);
    }
    for (const kpId of subjKps) {
      if (!info.listedKps.has(kpId)) err('INDEX_OMIT', `KP ${kpId} 未被 subjects/${sid}/index.json 收录`, `subjects/${sid}/index.json`);
    }
    // 每个 KP 的 chapterId 必须存在于 index，且 index 该章 kpIds 包含它
    for (const kpId of subjKps) {
      const rec = allKpIds.get(kpId)?.record;
      if (!rec) continue;
      const ch = info.chapters.find((c) => c.id === rec.chapterId);
      if (!ch) err('CHAPTER_REF', `KP ${kpId} 的 chapterId=${rec.chapterId} 不在 index.chapters 中`, allKpIds.get(kpId).file);
      else if (!ch.kpIds.includes(kpId)) err('CHAPTER_REF', `KP ${kpId} 未被其 chapterId=${rec.chapterId} 的 kpIds 收录`, allKpIds.get(kpId).file);
    }
  }

  // 题目分片校验
  const questionIds = new Map(); // qid -> file
  const allQuestions = [];
  for (const [sid, shards] of cd.questionShardsBySubject) {
    if (!SUBJECT_IDS.includes(sid)) {
      err('PATH', `questions 目录下出现未知学科目录: questions/${sid}`, `questions/${sid}`);
      continue;
    }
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
        const raw = sh.data[i];
        const label = `${sh.file}#${i + 1}`;
        const parsed = addZod(QuestionSchema, raw, label);
        if (!parsed.ok) continue;
        const q = parsed.data;
        allQuestions.push({ q, file: sh.file });
        // id 规则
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
        // kpIds
        const sameSubjectKp = new Set();
        for (const kid of q.kpIds) {
          const hit = allKpIds.get(kid);
          if (!hit) err('KP_REF', `题目 ${q.id} 引用了不存在的 kpId: ${kid}`, label);
          else if (hit.subject !== q.subject) err('KP_REF', `题目 ${q.id}(subject=${q.subject}) 引用了其他学科的 KP: ${kid}`, label);
          else sameSubjectKp.add(kid);
        }
        if (q.subject === 'comprehensive') err('COMPREHENSIVE_Q', `comprehensive 为 system 学科，不应有题目: ${q.id}`, label);
        // 选项与答案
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
        // sources
        for (const s of q.sources) {
          if (!sourceById.has(s.sourceId)) err('SOURCE_REF', `题目 ${q.id} 引用了不存在的 sourceId: ${s.sourceId}`, label);
          if (!s.locator || !s.locator.trim()) err('LOCATOR', `题目 ${q.id} 的 locator 为空`, label);
        }
        // confidence 重算
        if (sourceById.size > 0) {
          const computed = confidenceFromItem(q, 'question', sourceById);
          const cmp = confidenceMatches(q.confidence, computed);
          if (!cmp.ok) err('CONFIDENCE', `题目 ${q.id} 的 confidence 快照与 03 §7 重算不一致: ${cmp.detail}`, label);
          else if (q.status === 'published' && computed.score < 0.65) warn('LOW_CONF', `题目 ${q.id} 为 published 但 score=${computed.score} < 0.65（不可入自动队列）`, label);
          if (q.status === 'published' && computed.score >= 0.65) summary.eligibleQuestions++;
        }
      }
    }
  }
  summary.kps = allKpIds.size;
  summary.questions = allQuestions.length;

  // 题目 kpIds 必须被该 KP 的 index 收录（已由 KP 校验覆盖）；comprehensive 无题
  if (allQuestions.some((x) => x.q.subject === 'comprehensive')) {
    // 已在逐条校验时记录 COMPREHENSIVE_Q
  }

  // —— 5. monitor/queue.json ——
  if (!cd.exists('monitor/queue.json')) {
    err('MISSING', '缺少 monitor/queue.json', 'monitor/queue.json');
  } else if (cd.queue !== null) {
    const qp = addZod(MonitorQueueSchema, cd.queue, 'monitor/queue.json');
    if (qp.ok) {
      const pending = new Set();
      for (const it of qp.data.items) {
        if (!sourceById.has(it.sourceId)) err('QUEUE_SRC', `queue 条目 ${it.id} 的 sourceId 不存在: ${it.sourceId}`, 'monitor/queue.json');
        for (const kid of it.affectedKpIds) {
          if (!allKpIds.has(kid)) err('QUEUE_KP', `queue 条目 ${it.id} 的 affectedKpIds 含不存在的 KP: ${kid}`, 'monitor/queue.json');
        }
        if (pending.has(it.id)) err('DUP_ID', `queue 条目 id 重复: ${it.id}`, 'monitor/queue.json');
        pending.add(it.id);
      }
    }
  }

  // —— 6. 目录洁净性（kp/ questions/ subjects/ 仅允许规定路径） ——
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

  // —— 7. manifest（存在则校验 schema；内容不一致仅警告，提示重建） ——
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
        if (parsed.data.revision !== rev || !sameFiles || parsed.data.counts.kps !== summary.kps || parsed.data.counts.questions !== summary.questions) {
          warn('MANIFEST_STALE', `manifest.json 与当前内容不一致（revision=${parsed.data.revision}, 当前=${rev}），请运行 build-manifest.mjs`, 'manifest.json');
        }
      }
    }
  }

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
    console.log(`  subjects=${summary.subjects} kps=${summary.kps} questions=${summary.questions} eligibleKps=${summary.eligibleKps} eligibleQuestions=${summary.eligibleQuestions}`);
    if (printWarnings && warnings.length) {
      console.log(`\n⚠ 警告 ${warnings.length} 条:`);
      for (const w of warnings.slice(0, 50)) console.log(`  [${w.code}] ${w.message}${w.file ? ` (${w.file})` : ''}`);
      if (warnings.length > 50) console.log(`  … 其余 ${warnings.length - 50} 条省略`);
    }
    if (errors.length) {
      console.log(`\n✗ 错误 ${errors.length} 条:`);
      for (const e of errors) console.log(`  [${e.code}] ${e.message}${e.file ? ` (${e.file})` : ''}`);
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
