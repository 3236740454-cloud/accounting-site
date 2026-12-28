import { SUBJECT_IDS, type SubjectId } from '@accounting/contracts';
import type { QueueCandidate } from '@accounting/core';

/**
 * 自动推流候选来源：内容仓库的已发布题目（04 内容契约 manifest.json → questions/<subject>/<YYYY-MM>.json）。
 *
 * I-11：只把 `status === 'published'` 且 `confidence.score >= 0.65` 的题目作为自动候选；
 * 未发布 / 低置信度题目一律不进自动队列（用户仍可手动加入）。
 *
 * 该 provider 永不抛错：内容仓库不可达时退回上次缓存或空候选（GET /api/queue/today 仍可工作）。
 */

export const DEFAULT_MIN_CONFIDENCE = 0.65;
const EPSILON = 1e-9;
const DEFAULT_MANIFEST_TTL_MS = 60_000;

export interface ContentCandidatesOptions {
  /** 内容仓库基址，如 https://accounting-site-content.pages.dev（末尾斜杠可有可无）。 */
  baseUrl: string;
  fetchImpl?: typeof fetch;
  minConfidence?: number;
  /** manifest 缓存时长（毫秒），默认 60s；0 表示每次重取。 */
  manifestTtlMs?: number;
  nowMs?: () => number;
}

const SUBJECT_SET: ReadonlySet<string> = new Set(SUBJECT_IDS);

function toCandidate(raw: unknown, minConfidence: number): QueueCandidate | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const q = raw as Record<string, unknown>;
  if (q.status !== 'published') return null;
  const confidence = q.confidence as { score?: unknown } | null | undefined;
  const score = typeof confidence?.score === 'number' ? confidence.score : null;
  if (score === null || score < minConfidence - EPSILON) return null;
  if (typeof q.id !== 'string' || q.id.length === 0) return null;
  if (typeof q.subject !== 'string' || !SUBJECT_SET.has(q.subject)) return null;
  if (typeof q.difficulty !== 'number' || !Number.isFinite(q.difficulty)) return null;
  if (typeof q.examWeight !== 'number' || !Number.isFinite(q.examWeight)) return null;
  const kpIds = Array.isArray(q.kpIds) ? q.kpIds.filter((k): k is string => typeof k === 'string') : [];
  return {
    questionId: q.id,
    subject: q.subject as SubjectId,
    difficulty: q.difficulty,
    examWeight: q.examWeight,
    kpIds,
  };
}

export function createContentCandidates(options: ContentCandidatesOptions): () => Promise<QueueCandidate[]> {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const ttlMs = options.manifestTtlMs ?? DEFAULT_MANIFEST_TTL_MS;
  const nowMs = options.nowMs ?? (() => Date.now());

  let cached: { revision: string; fetchedAt: number; all: QueueCandidate[] } | null = null;

  async function fetchJson(url: string): Promise<unknown> {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`content fetch failed: ${url} → ${res.status}`);
    return res.json();
  }

  return async () => {
    try {
      if (cached && ttlMs > 0 && nowMs() - cached.fetchedAt < ttlMs) return cached.all;
      const manifest = await fetchJson(`${baseUrl}/manifest.json`);
      const revision =
        typeof manifest === 'object' && manifest !== null && typeof (manifest as { revision?: unknown }).revision === 'string'
          ? (manifest as { revision: string }).revision
          : '';
      if (cached && revision !== '' && cached.revision === revision) {
        cached.fetchedAt = nowMs();
        return cached.all;
      }
      const files =
        typeof manifest === 'object' && manifest !== null && Array.isArray((manifest as { files?: unknown }).files)
          ? ((manifest as { files: Array<{ path?: unknown }> }).files)
          : [];
      const questionFiles = files
        .map((f) => (typeof f?.path === 'string' ? f.path : ''))
        .filter((p) => p.startsWith('questions/') && p.endsWith('.json'));

      const results = await Promise.all(
        questionFiles.map(async (path) => {
          try {
            const data = await fetchJson(`${baseUrl}/${path}`);
            return Array.isArray(data) ? data : [];
          } catch {
            return [] as unknown[];
          }
        }),
      );

      const seen = new Set<string>();
      const all: QueueCandidate[] = [];
      for (const list of results) {
        for (const raw of list) {
          const candidate = toCandidate(raw, minConfidence);
          if (!candidate || seen.has(candidate.questionId)) continue;
          seen.add(candidate.questionId);
          all.push(candidate);
        }
      }
      cached = { revision, fetchedAt: nowMs(), all };
      return all;
    } catch {
      return cached?.all ?? [];
    }
  };
}
