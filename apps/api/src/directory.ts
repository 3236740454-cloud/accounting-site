import { SUBJECT_IDS, type SubjectId } from '@accounting/contracts';

/**
 * 内容目录（v2 · docs/08 §4.2）：把题目映射到知识点、并给知识点标题/学科。
 *
 * 数据来源是内容仓库（04 内容契约 manifest.json）：
 * - `outline.json`（v2 大纲）：subjects[].chapters[].sections[].topics[] 每项 { id, title, requirement, kpId }；
 * - 无 outline.json 的旧内容：`kp/<subject>/<kpId>.json` 逐文件读 id/title/subject；
 * - `questions/*.json`：每题 id / subject / kpIds（无论发布状态，便于映射已学题目）。
 *
 * 该 provider 永不抛错：内容仓库不可达时退回上次缓存或空目录（复盘端点仍返回 200，只是没有 KP 维度）。
 */

export interface KpMeta {
  kpId: string;
  title: string;
  subject: SubjectId;
}

export interface ContentDirectory {
  /** kpId → 标题/学科。 */
  kps: Map<string, KpMeta>;
  /** questionId → kpIds。 */
  questionKps: Map<string, string[]>;
  /** questionId → 学科（KP 缺元数据时回退学科用）。 */
  questionSubjects: Map<string, SubjectId>;
}

export type ContentDirectoryProvider = (baseUrl: string) => Promise<ContentDirectory>;

export interface ContentDirectoryOptions {
  fetchImpl?: typeof fetch;
  /** 目录缓存时长（毫秒），默认 60000；0 表示每次重取。 */
  ttlMs?: number;
  nowMs?: () => number;
  /** 无 outline 时为 kp/*.json 并发抓取的并发上限，默认 8。 */
  concurrency?: number;
}

const SUBJECT_SET: ReadonlySet<string> = new Set(SUBJECT_IDS);
const DEFAULT_TTL_MS = 60_000;

export function emptyDirectory(): ContentDirectory {
  return { kps: new Map(), questionKps: new Map(), questionSubjects: new Map() };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asSubject(v: unknown): SubjectId | null {
  return typeof v === 'string' && SUBJECT_SET.has(v) ? (v as SubjectId) : null;
}

/** 有并发上限的 map（保持结果顺序）。 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const idx = next;
      next += 1;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** 解析 outline.json（v2 大纲）→ kpId → { title, subject }。 */
export function parseOutlineDirectory(raw: unknown): Map<string, KpMeta> {
  const kps = new Map<string, KpMeta>();
  if (!isRecord(raw) || !Array.isArray(raw.subjects)) return kps;
  for (const subj of raw.subjects) {
    if (!isRecord(subj)) continue;
    const subject = asSubject(subj.id);
    if (!subject || !Array.isArray(subj.chapters)) continue;
    for (const ch of subj.chapters) {
      if (!isRecord(ch) || !Array.isArray(ch.sections)) continue;
      for (const sec of ch.sections) {
        if (!isRecord(sec) || !Array.isArray(sec.topics)) continue;
        for (const topic of sec.topics) {
          if (!isRecord(topic)) continue;
          const kpId = topic.kpId;
          const title = topic.title;
          if (typeof kpId !== 'string' || kpId.length === 0) continue;
          if (kps.has(kpId)) continue;
          const titleText = typeof title === 'string' && title.trim() !== '' ? title : kpId;
          kps.set(kpId, { kpId, title: titleText, subject });
        }
      }
    }
  }
  return kps;
}

function kpMetaFromFile(raw: unknown): KpMeta | null {
  if (!isRecord(raw)) return null;
  const kpId = raw.id;
  const subject = asSubject(raw.subject);
  if (typeof kpId !== 'string' || kpId.length === 0 || !subject) return null;
  const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title : kpId;
  return { kpId, title, subject };
}

export function createContentDirectoryProvider(
  options: ContentDirectoryOptions = {},
): ContentDirectoryProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const nowMs = options.nowMs ?? (() => Date.now());
  const concurrency = options.concurrency ?? 8;
  const cache = new Map<string, { revision: string; fetchedAt: number; dir: ContentDirectory }>();

  async function fetchJson(url: string): Promise<unknown> {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`content fetch failed: ${url} → ${res.status}`);
    return res.json();
  }

  async function loadDirectory(root: string, files: string[]): Promise<ContentDirectory> {
    const dir = emptyDirectory();
    const questionFiles = files.filter((p) => p.startsWith('questions/') && p.endsWith('.json'));
    const kpFiles = files.filter((p) => p.startsWith('kp/') && p.endsWith('.json'));
    const hasOutline = files.includes('outline.json');

    // 1) KP 元数据：优先 v2 大纲（1 个请求）；旧内容退回逐 kp 文件。
    if (hasOutline) {
      try {
        const outline = await fetchJson(`${root}/outline.json`);
        for (const [kpId, meta] of parseOutlineDirectory(outline)) dir.kps.set(kpId, meta);
      } catch {
        // outline 不可达 → 走下面的旧内容兜底。
      }
    }
    if (dir.kps.size === 0 && kpFiles.length > 0) {
      const raws = await mapLimit(kpFiles, concurrency, async (path) => {
        try {
          return await fetchJson(`${root}/${path}`);
        } catch {
          return null;
        }
      });
      for (const raw of raws) {
        const meta = kpMetaFromFile(raw);
        if (meta && !dir.kps.has(meta.kpId)) dir.kps.set(meta.kpId, meta);
      }
    }

    // 2) 题目 → kpIds / subject。
    const questionLists = await mapLimit(questionFiles, concurrency, async (path) => {
      try {
        const data = await fetchJson(`${root}/${path}`);
        return Array.isArray(data) ? data : [];
      } catch {
        return [] as unknown[];
      }
    });
    for (const list of questionLists) {
      for (const raw of list) {
        if (!isRecord(raw)) continue;
        const id = raw.id;
        const subject = asSubject(raw.subject);
        if (typeof id !== 'string' || id.length === 0) continue;
        const kpIds = Array.isArray(raw.kpIds)
          ? raw.kpIds.filter((k): k is string => typeof k === 'string' && k.length > 0)
          : [];
        if (!dir.questionKps.has(id)) dir.questionKps.set(id, kpIds);
        if (subject && !dir.questionSubjects.has(id)) dir.questionSubjects.set(id, subject);
      }
    }
    return dir;
  }

  return async (baseUrl: string): Promise<ContentDirectory> => {
    const root = baseUrl.replace(/\/+$/, '');
    const hit = cache.get(root);
    if (hit && ttlMs > 0 && nowMs() - hit.fetchedAt < ttlMs) return hit.dir;
    try {
      const manifest = await fetchJson(`${root}/manifest.json`);
      const revision =
        isRecord(manifest) && typeof manifest.revision === 'string' ? manifest.revision : '';
      if (hit && revision !== '' && hit.revision === revision) {
        hit.fetchedAt = nowMs();
        return hit.dir;
      }
      const files =
        isRecord(manifest) && Array.isArray(manifest.files)
          ? manifest.files
              .map((f) => (isRecord(f) && typeof f.path === 'string' ? f.path : ''))
              .filter((p) => p.length > 0)
          : [];
      const dir = await loadDirectory(root, files);
      cache.set(root, { revision, fetchedAt: nowMs(), dir });
      return dir;
    } catch {
      return hit?.dir ?? emptyDirectory();
    }
  };
}

/** KP 元数据：目录里没有时用 kpId 当标题 + 调用方给的兜底学科（来自关联题目的 subject）。 */
export function kpMetaOf(
  directory: ContentDirectory,
  kpId: string,
  fallbackSubject?: SubjectId,
): KpMeta | null {
  const meta = directory.kps.get(kpId);
  if (meta) return meta;
  if (fallbackSubject) return { kpId, title: kpId, subject: fallbackSubject };
  return null;
}
