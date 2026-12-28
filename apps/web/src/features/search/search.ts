import type {
  KnowledgePointDTO,
  QuestionDTO,
  SynonymsFile,
} from '@accounting/contracts';

/**
 * 字段权重：title > tags > aliases > summary/stem > explanation（05 §5 搜索）。
 * v2：aliases（KP 别名/俗称）权重低于 title、高于 summary（docs/08 §5.5）。
 */
export const FIELD_WEIGHTS = {
  title: 100,
  tags: 60,
  aliases: 50,
  summaryOrStem: 30,
  explanation: 15,
} as const;

/** 同义词命中相对主词的权重。 */
const SYNONYM_FACTOR = 0.6;
/** 整串查询在 title 中完整出现时的额外加分。 */
const TITLE_PHRASE_BONUS = 50;
/** title 以查询开头的额外加分。 */
const TITLE_PREFIX_BONUS = 30;

export interface SearchSnapshot {
  kps?: Record<string, KnowledgePointDTO>;
  questions?: Record<string, QuestionDTO>;
}

export interface KpHit {
  kp: KnowledgePointDTO;
  score: number;
}

export interface QuestionHit {
  question: QuestionDTO;
  score: number;
}

export interface SearchResults {
  kps: KpHit[];
  questions: QuestionHit[];
  /** 实际参与匹配的词条（含同义词扩展），用于高亮与调试。 */
  terms: string[];
  /** 主词（用户输入分词）。 */
  primaryTerms: string[];
}

/** 归一化：NFKC + 小写 + 折叠空白。 */
export function normalizeText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** 分词：按空白与标点切分；CJK 连续串保持为一个词。 */
export function tokenizeQuery(query: string): string[] {
  const norm = normalizeText(query);
  if (!norm) return [];
  const parts = norm.split(/[\s,，。.、;；:：!！?？()（）[\]【】{}《》<>"“”'‘’/\\|+&~`@#$%^*=_-]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export interface ExpandedTerms {
  primary: string[];
  /** 主词 → 同义词列表（不含主词自身）。 */
  synonyms: Map<string, string[]>;
  /** 全部参与匹配的词条（主词 + 同义词），去重。 */
  all: string[];
}

/** 同义词扩展：synonyms.map 形如 { "增值税": ["销项税","进项税"] }，双向生效（子项作键时也可反查）。 */
export function expandTerms(primary: string[], synonyms?: SynonymsFile | null): ExpandedTerms {
  const map = new Map<string, string[]>();
  const all: string[] = [];
  const seen = new Set<string>();
  const pushAll = (t: string) => {
    if (t && !seen.has(t)) {
      seen.add(t);
      all.push(t);
    }
  };
  for (const t of primary) pushAll(t);
  const raw = synonyms?.map ?? {};
  for (const term of primary) {
    const found = new Set<string>();
    for (const [key, values] of Object.entries(raw)) {
      const k = normalizeText(key);
      const vals = (values ?? []).map((v) => normalizeText(v)).filter(Boolean);
      if (k === term) vals.forEach((v) => found.add(v));
      if (vals.includes(term)) found.add(k);
      // 同义词本身作为 tick 的子串（如 term 是 vals 中某个词的一部分）不扩展，避免噪声。
    }
    found.delete(term);
    if (found.size > 0) {
      const list = [...found].sort();
      map.set(term, list);
      list.forEach(pushAll);
    }
  }
  return { primary, synonyms: map, all };
}

export interface FieldStrings {
  title: string;
  tags: string;
  aliases: string;
  summary: string;
  explanation: string;
}

function fieldStringsKp(kp: KnowledgePointDTO): FieldStrings {
  return {
    title: normalizeText(kp.title ?? ''),
    tags: normalizeText((kp.tags ?? []).join(' ')),
    aliases: normalizeText((Array.isArray(kp.aliases) ? kp.aliases : []).join(' ')),
    summary: normalizeText(kp.summary ?? ''),
    explanation: normalizeText(blocksPlainText(kp.blocks)),
  };
}

function fieldStringsQuestion(q: QuestionDTO): FieldStrings {
  const optionText = (q.options ?? []).map((o) => o.text).join(' ');
  return {
    title: normalizeText(q.stem ?? ''),
    tags: normalizeText(`${q.type ?? ''} ${(q.kpIds ?? []).join(' ')}`),
    aliases: '',
    summary: normalizeText(q.stem ?? ''),
    explanation: normalizeText(`${q.explanation ?? ''} ${optionText}`),
  };
}

/** 把 KP 的 blocks 拍平成纯文本（作为 explanation 权重的匹配面）。 */
export function blocksPlainText(blocks: KnowledgePointDTO['blocks'] | undefined): string {
  if (!blocks || blocks.length === 0) return '';
  const parts: string[] = [];
  for (const b of blocks) {
    if (!b) continue;
    if (b.kind === 'text') parts.push(b.text ?? '');
    else if (b.kind === 'formula') parts.push(`${b.latex ?? ''} ${b.text ?? ''}`);
    else if (b.kind === 'table') parts.push((b.rows ?? []).map((r) => r.join(' ')).join(' '));
    else if (b.kind === 'callout') parts.push(b.text ?? '');
    else if (b.kind === 'case') parts.push(`${b.title ?? ''} ${b.text ?? ''}`);
  }
  return parts.join(' ');
}

export interface ScoredDoc {
  score: number;
  titleMatchesQuery: boolean;
}

/** 对单个文档打分；不命中任何词条返回 null。 */
export function scoreFields(
  fields: FieldStrings,
  expanded: ExpandedTerms,
  normalizedQuery: string,
): ScoredDoc | null {
  if (expanded.all.length === 0) return null;
  let score = 0;
  let matched = false;
  for (const term of expanded.all) {
    const isPrimary = expanded.primary.includes(term);
    const factor = isPrimary ? 1 : SYNONYM_FACTOR;
    const hitIn = (text: string) => text.length > 0 && text.includes(term);
    const titleHit = hitIn(fields.title);
    if (titleHit) {
      score += FIELD_WEIGHTS.title * factor;
      matched = true;
    }
    if (hitIn(fields.tags)) {
      score += FIELD_WEIGHTS.tags * factor;
      matched = true;
    }
    if (hitIn(fields.aliases)) {
      score += FIELD_WEIGHTS.aliases * factor;
      matched = true;
    }
    if (hitIn(fields.summary)) {
      score += FIELD_WEIGHTS.summaryOrStem * factor;
      matched = true;
    }
    if (hitIn(fields.explanation)) {
      score += FIELD_WEIGHTS.explanation * factor;
      matched = true;
    }
  }
  if (!matched) return null;
  const titlePhrase = normalizedQuery.length > 0 && fields.title.includes(normalizedQuery);
  if (titlePhrase) score += TITLE_PHRASE_BONUS;
  if (normalizedQuery.length > 0 && fields.title.startsWith(normalizedQuery)) score += TITLE_PREFIX_BONUS;
  return { score, titleMatchesQuery: titlePhrase };
}

/**
 * 内存索引检索：对 kps/questions 全量打分，返回按分数降序（同分按 id 升序）的两组结果。
 * - 权重：title 100 > tags 60 > aliases 50 > summary/stem 30 > explanation 15；
 * - 同义词权重 0.6，主词与同义词任一命中即纳入结果。
 */
export function searchContent(
  snapshot: SearchSnapshot | null | undefined,
  query: string,
  synonyms?: SynonymsFile | null,
  limit = 30,
): SearchResults {
  const normalizedQuery = normalizeText(query);
  const primary = tokenizeQuery(query);
  if (!snapshot || primary.length === 0) {
    return { kps: [], questions: [], terms: [], primaryTerms: primary };
  }
  const expanded = expandTerms(primary, synonyms);
  const kps: KpHit[] = [];
  const questions: QuestionHit[] = [];

  for (const kp of Object.values(snapshot.kps ?? {})) {
    const scored = scoreFields(fieldStringsKp(kp), expanded, normalizedQuery);
    if (scored) kps.push({ kp, score: scored.score });
  }
  for (const q of Object.values(snapshot.questions ?? {})) {
    const scored = scoreFields(fieldStringsQuestion(q), expanded, normalizedQuery);
    if (scored) questions.push({ question: q, score: scored.score });
  }
  kps.sort((a, b) => b.score - a.score || (a.kp.id < b.kp.id ? -1 : a.kp.id > b.kp.id ? 1 : 0));
  questions.sort(
    (a, b) => b.score - a.score || (a.question.id < b.question.id ? -1 : a.question.id > b.question.id ? 1 : 0),
  );
  return {
    kps: kps.slice(0, Math.max(0, limit)),
    questions: questions.slice(0, Math.max(0, limit)),
    terms: expanded.all,
    primaryTerms: primary,
  };
}

/**
 * v2：命中别名提示（docs/08 §5.5）——返回 KP 中「命中检索词、但标题里没有」的别名，
 * 用于在搜索结果卡片上说明为什么该 KP 被命中。最多 3 个。
 */
export function kpAliasHints(kp: Pick<KnowledgePointDTO, 'title'> & { aliases?: string[] }, terms: string[]): string[] {
  const aliases = Array.isArray(kp.aliases) ? kp.aliases : [];
  const title = normalizeText(kp.title ?? '');
  const hints: string[] = [];
  for (const alias of aliases) {
    const na = normalizeText(alias ?? '');
    if (!na) continue;
    const hit = terms.some((t) => t.length > 0 && na.includes(t) && !title.includes(t));
    if (hit && !hints.includes(alias)) hints.push(alias);
    if (hints.length >= 3) break;
  }
  return hints;
}

export interface HighlightPart {
  text: string;
  hit: boolean;
}

/** 高亮切分：按全部命中词条（大小写不敏感）把文本切成命中/未命中片段。 */
export function highlightParts(text: string, terms: string[]): HighlightPart[] {
  if (!text) return [];
  const valid = terms.map((t) => t.trim()).filter(Boolean);
  if (valid.length === 0) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const marks: Array<[number, number]> = [];
  for (const term of valid) {
    const t = term.toLowerCase();
    if (!t) continue;
    let from = 0;
    for (;;) {
      const idx = lower.indexOf(t, from);
      if (idx === -1) break;
      marks.push([idx, idx + t.length]);
      from = idx + Math.max(1, t.length);
    }
  }
  if (marks.length === 0) return [{ text, hit: false }];
  marks.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const m of marks) {
    const last = merged[merged.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else merged.push([m[0], m[1]]);
  }
  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) parts.push({ text: text.slice(cursor, s), hit: false });
    parts.push({ text: text.slice(s, e), hit: true });
    cursor = e;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}
