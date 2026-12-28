// scripts/lib/content-lib.mjs
// 内容仓库公共库：路径约定、JSON 读写、置信度重算（03 §7 公式）。
// 仅被 scripts/*.mjs 引用；不修改 packages/contracts。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(SCRIPTS_DIR, '..');
/** 默认内容仓库根：与 accounting-site 同级的 accounting-site-content/。可用 --root 或 CONTENT_ROOT 覆盖。 */
export const DEFAULT_CONTENT_ROOT = path.resolve(REPO_ROOT, '..', 'accounting-site-content');
export const CONTENT_SCHEMA_VERSION = 1;
export const SCHEMA_VERSION = 1;
/** 置信度快照的固定计算时刻（与所有条目的 confidence.computedAt 一致；校验时以它作为 now 重算）。 */
export const CONFIDENCE_NOW = '2026-12-28T10:00:00+08:00';
/** manifest 的默认 builtAt（固定值保证同内容重复构建字节级可复现；可用 --built-at 覆盖）。 */
export const DEFAULT_BUILT_AT = '2026-12-28T10:00:00+08:00';

/** docs/08 §1.1：7 学科（显示顺序）。会计学 main；其余 branch；comprehensive 为 system（无题，不进自动队列）。 */
export const SUBJECT_IDS = ['accounting', 'audit', 'fm', 'tax', 'law', 'strategy-risk', 'comprehensive'];
export const SUBJECT_ROLE = {
  accounting: 'main',
  audit: 'branch',
  fm: 'branch',
  tax: 'branch',
  law: 'branch',
  'strategy-risk': 'branch',
  comprehensive: 'system',
};
export const SUBJECT_TITLES = {
  accounting: '会计学',
  audit: '审计',
  fm: '财务成本管理',
  tax: '税法',
  law: '经济法',
  'strategy-risk': '战略与风控',
  comprehensive: '综合素质',
};

/** 03 §7：四维置信度的权重与阈值（I-11）。 */
export const CONFIDENCE_THRESHOLD = 0.65;
export const CONFIDENCE_VERIFIED_THRESHOLD = 0.8;
export const TIER_SCORE = {
  official: 1.0,
  textbook: 0.85,
  'cpa-material': 0.8,
  'third-party': 0.65,
  other: 0.3,
};
export const TIER_RANK = { official: 5, textbook: 4, 'cpa-material': 3, 'third-party': 2, other: 1 };

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

export function resolveRoot(args) {
  const root = args.root || process.env.CONTENT_ROOT || DEFAULT_CONTENT_ROOT;
  return path.resolve(String(root));
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`JSON 解析失败 ${file}: ${e.message}`);
  }
}

/** 规范化写出：UTF-8、2 空格缩进、末尾换行。对象键顺序由构造顺序决定（固定）。 */
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.endsWith('\n') ? text : text + '\n', 'utf8');
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** 递归列出内容仓库中参与 manifest 的文件（排除 manifest.json 自身、.git、reports/、staging/（待合入包）、.work/）。 */
export function listManifestFiles(root) {
  const out = [];
  const skipDirs = new Set(['.git', 'node_modules', 'reports', 'staging', '.work']);
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const abs = path.join(dir, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (skipDirs.has(ent.name)) continue;
        walk(abs, r);
      } else if (ent.isFile()) {
        if (r === 'manifest.json') continue;
        out.push({ path: r, abs });
      }
    }
  };
  walk(root, '');
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

/** manifest revision：把按 path 排序的 `${path}\n${sha256}\n` 依次拼接后取 sha256，前缀 sha256:。 */
export function computeRevision(fileEntries) {
  const sorted = [...fileEntries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const tree = sorted.map((f) => `${f.path}\n${f.sha256}\n`).join('');
  return `sha256:${sha256Hex(Buffer.from(tree, 'utf8'))}`;
}

/** 03 §7 置信度公式（与 packages/core/src/confidence.ts 契约一致）。 */
export function computeConfidence(input, now) {
  const sourceLevel = TIER_SCORE[input.sourceTier] ?? TIER_SCORE.other;
  const examCorroboration = Math.min(1, (input.examRefs?.length ?? 0) / 2);
  const ageDays = (now.getTime() - Date.parse(input.sourceDate)) / 86400000;
  const timeliness = ageDays <= 180 ? 1.0 : ageDays <= 365 ? 0.85 : ageDays <= 730 ? 0.65 : 0.4;
  const distinct = Math.max(1, input.distinctSources ?? 1);
  const crossSource = Math.min(1, 0.4 + 0.3 * (distinct - 1));
  const score = Math.round((0.35 * sourceLevel + 0.25 * examCorroboration + 0.2 * timeliness + 0.2 * crossSource) * 1000) / 1000;
  const level = score >= CONFIDENCE_VERIFIED_THRESHOLD ? 'verified' : score >= CONFIDENCE_THRESHOLD ? 'review' : 'draft';
  return { score, dims: { sourceLevel, examCorroboration, timeliness, crossSource }, level };
}

/**
 * 由条目的 sources + examRefs 推导 ConfidenceInput（内容仓库约定，README 与脚本同述）：
 * - distinctSources = 引用到的唯一 sourceId 数；
 * - sourceTier = 引用来源里最高等级（official > textbook > cpa-material > third-party > other）；
 * - sourceDate = 引用来源中最早的 publishedAt（保守取最旧）；
 * - examRefs = 题目自带（KP 无此字段 → []）。
 * now 取 confidence.computedAt（快照自带计算时刻），保证重算确定、不随系统时间漂移。
 */
export function confidenceFromItem(item, kind, sourceById) {
  const refs = Array.isArray(item.sources) ? item.sources : [];
  const ids = [...new Set(refs.map((r) => r?.sourceId).filter(Boolean))];
  const entries = ids.map((id) => sourceById.get(id)).filter(Boolean);
  let sourceTier = 'other';
  let bestRank = 0;
  for (const e of entries) {
    const rk = TIER_RANK[e.tier] ?? 0;
    if (rk > bestRank) {
      bestRank = rk;
      sourceTier = e.tier;
    }
  }
  const dates = entries.map((e) => e.publishedAt).filter(Boolean).sort();
  const sourceDate = dates[0] || '1970-01-01';
  const computedAt = item.confidence?.computedAt || CONFIDENCE_NOW;
  const now = new Date(computedAt);
  const input = {
    sourceTier,
    examRefs: kind === 'question' && Array.isArray(item.examRefs) ? item.examRefs : [],
    sourceDate,
    distinctSources: ids.length,
  };
  return computeConfidence(input, Number.isNaN(now.getTime()) ? new Date(CONFIDENCE_NOW) : now);
}

export function confidenceMatches(stored, computed) {
  const close = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9;
  if (!stored || typeof stored !== 'object') return { ok: false, detail: '缺少 confidence 对象' };
  if (!close(stored.score, computed.score)) return { ok: false, detail: `score 存储 ${stored.score} ≠ 重算 ${computed.score}` };
  const d = stored.dims || {};
  for (const k of ['sourceLevel', 'examCorroboration', 'timeliness', 'crossSource']) {
    if (!close(d[k], computed.dims[k])) return { ok: false, detail: `dims.${k} 存储 ${d[k]} ≠ 重算 ${computed.dims[k]}` };
  }
  if (stored.level !== computed.level) return { ok: false, detail: `level 存储 ${stored.level} ≠ 重算 ${computed.level}` };
  return { ok: true, detail: '' };
}

/**
 * 读取内容仓库全部 JSON（不校验 schema，校验在 validate-content.mjs）。
 * 返回结构化数据：subjects、indexes(Map)、kpFilesBySubject(Map<subject, [{file,data}]>)、
 * questionShardsBySubject(Map<subject, [{file,data}]>)、sources、synonyms、queue、parseErrors。
 * 缺失文件不入 parseErrors（由调用方用 exists() 判断）；JSON 语法错误入 parseErrors。
 */
export function loadContent(root) {
  const parseErrors = [];
  const exists = (rel) => fs.existsSync(path.join(root, rel));
  const read = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
      parseErrors.push({ file: rel, message: `JSON 解析失败: ${e.message}` });
      return null;
    }
  };

  const subjects = read('subjects.json');
  const indexes = new Map();
  if (Array.isArray(subjects)) {
    for (const s of subjects) {
      if (s && s.id) {
        const idx = read(`subjects/${s.id}/index.json`);
        if (idx !== null) indexes.set(s.id, idx);
      }
    }
  }
  const kpFilesBySubject = new Map();
  const kpDir = path.join(root, 'kp');
  if (fs.existsSync(kpDir)) {
    for (const subj of fs.readdirSync(kpDir).sort()) {
      const sd = path.join(kpDir, subj);
      if (!fs.statSync(sd).isDirectory()) continue;
      const list = [];
      for (const f of fs.readdirSync(sd).sort()) {
        if (!f.endsWith('.json')) continue;
        const rel = `kp/${subj}/${f}`;
        const data = read(rel);
        list.push({ file: rel, data, parseError: data === null && parseErrors.some((e) => e.file === rel) });
      }
      kpFilesBySubject.set(subj, list);
    }
  }
  const questionShardsBySubject = new Map();
  const qDir = path.join(root, 'questions');
  if (fs.existsSync(qDir)) {
    for (const subj of fs.readdirSync(qDir).sort()) {
      const sd = path.join(qDir, subj);
      if (!fs.statSync(sd).isDirectory()) continue;
      const list = [];
      for (const f of fs.readdirSync(sd).sort()) {
        if (!f.endsWith('.json')) continue;
        const rel = `questions/${subj}/${f}`;
        const data = read(rel);
        list.push({ file: rel, data });
      }
      questionShardsBySubject.set(subj, list);
    }
  }
  // v2：kb/ 站内快照（docs/08 §1.4）
  const kbDocFiles = [];
  const kbDocsDir = path.join(root, 'kb', 'docs');
  if (fs.existsSync(kbDocsDir)) {
    for (const f of fs.readdirSync(kbDocsDir).sort()) {
      if (!f.endsWith('.json')) continue;
      const rel = `kb/docs/${f}`;
      kbDocFiles.push({ docId: f.slice(0, -5), file: rel, data: read(rel) });
    }
  }
  return {
    root,
    exists,
    parseErrors,
    subjects,
    indexes,
    kpFilesBySubject,
    questionShardsBySubject,
    sources: read('sources/sources.json'),
    synonyms: read('search/synonyms.json'),
    queue: read('monitor/queue.json'),
    outline: read('outline.json'),
    kbIndex: read('kb/index.json'),
    kbDocFiles,
  };
}
