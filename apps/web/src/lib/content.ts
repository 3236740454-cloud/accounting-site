import { useEffect, useSyncExternalStore } from 'react';
import type {
  KbDoc,
  KbIndex,
  KnowledgePointDTO,
  Manifest,
  QuestionDTO,
  QuestionStat,
  SubjectIndex,
  SubjectInfo,
  SynonymsFile,
} from '@accounting/contracts';

/** 内容仓库根地址（manifest.json 所在目录）；由 VITE_CONTENT_BASE_URL 注入（01 I-07）。 */
export const CONTENT_BASE_URL: string = import.meta.env.VITE_CONTENT_BASE_URL ?? '';

export interface ContentSnapshot {
  manifest: Manifest;
  subjects: SubjectInfo[];
  /** subjectId → 学科索引（章节与 kpIds） */
  indexes: Record<string, SubjectIndex>;
  kps: Record<string, KnowledgePointDTO>;
  questions: Record<string, QuestionDTO>;
  synonyms: SynonymsFile;
}

export type ContentStatus = 'idle' | 'loading' | 'ready' | 'error';

/** 快照来源：network=本次拉取；cache=revision 未变命中本地缓存；cache-fallback=网络不可达回退缓存。 */
export type ContentSource = 'network' | 'cache' | 'cache-fallback';

export interface ContentState {
  status: ContentStatus;
  snapshot: ContentSnapshot | null;
  error: string | null;
  /** 正在展示的可能是过期缓存（manifest 不可达或 revision 已变但全量拉取失败）时为 true。 */
  isStale: boolean;
  /**
   * 已有快照时的后台刷新中标志（不清空页面）。
   * 可选：兼容只构造 {status,snapshot,error,isStale,refresh} 的旧 mock（feed/comprehensive 的测试桩）；
   * useContent() 的返回值始终包含该字段。
   */
  isRefreshing?: boolean;
  refresh: () => void;
  /** refresh 的别名（兼容 05 §7 的 reload 记法）。可选原因同 isRefreshing；useContent() 始终返回。 */
  reload?: () => void;
}

/* ------------------------------------------------------------------ */
/* 缓存                                                                */
/* ------------------------------------------------------------------ */

export const CONTENT_CACHE_PREFIX = 'accounting:content:v1:';

interface CacheRecord {
  revision: string;
  savedAt: number;
  snapshot: ContentSnapshot;
}

export interface ContentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadContentOptions {
  /** 默认 CONTENT_BASE_URL（VITE_CONTENT_BASE_URL）。 */
  baseUrl?: string;
  /** 默认全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 默认 window.localStorage；传 null 可禁用缓存。 */
  storage?: ContentStorage | null;
}

export interface LoadContentResult {
  snapshot: ContentSnapshot | null;
  source: ContentSource | null;
  isStale: boolean;
  error: string | null;
}

/** 去掉末尾斜杠；空字符串表示与站点同源的根路径。 */
export function normalizeBaseUrl(url: string): string {
  return (url ?? '').trim().replace(/\/+$/, '');
}

/** 拼接内容仓库内文件的 URL：base 为空时用站点根路径（保证子路由下也能取到）。 */
export function resolveContentUrl(baseUrl: string, path: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const clean = path.replace(/^\/+/, '');
  return base ? `${base}/${clean}` : `/${clean}`;
}

function cacheKey(baseUrl: string): string {
  return `${CONTENT_CACHE_PREFIX}${normalizeBaseUrl(baseUrl) || 'root'}`;
}

function defaultStorage(): ContentStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    /* 隐私模式等场景访问 localStorage 会抛错：当作无缓存 */
  }
  return null;
}

function readCache(storage: ContentStorage | null, key: string): CacheRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const rec = JSON.parse(raw) as Partial<CacheRecord> | null;
    if (
      !rec ||
      typeof rec.revision !== 'string' ||
      !rec.snapshot ||
      typeof rec.snapshot !== 'object' ||
      !rec.snapshot.manifest ||
      rec.snapshot.manifest.revision !== rec.revision ||
      !Array.isArray(rec.snapshot.subjects)
    ) {
      return null;
    }
    const snapshot: ContentSnapshot = {
      manifest: rec.snapshot.manifest,
      subjects: rec.snapshot.subjects,
      indexes: rec.snapshot.indexes ?? {},
      kps: rec.snapshot.kps ?? {},
      questions: rec.snapshot.questions ?? {},
      synonyms: rec.snapshot.synonyms ?? { version: 1, map: {} },
    };
    return { revision: rec.revision, savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : 0, snapshot };
  } catch {
    return null;
  }
}

function writeCache(storage: ContentStorage | null, key: string, snapshot: ContentSnapshot): void {
  if (!storage) return;
  try {
    const rec: CacheRecord = {
      revision: snapshot.manifest.revision,
      savedAt: Date.now(),
      snapshot,
    };
    storage.setItem(key, JSON.stringify(rec));
  } catch {
    /* 配额不足等：忽略，内存快照仍可用 */
  }
}

/* ------------------------------------------------------------------ */
/* 拉取                                                                */
/* ------------------------------------------------------------------ */

function errorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return `${fallback}：${err.message}`;
  if (typeof err === 'string' && err) return `${fallback}：${err}`;
  return fallback;
}

async function fetchJson<T>(fetchImpl: typeof fetch, url: string): Promise<T> {
  const res = await fetchImpl(url, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
  return (await res.json()) as T;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

function isManifest(value: unknown): value is Manifest {
  const m = value as Partial<Manifest> | null;
  return (
    !!m &&
    typeof m === 'object' &&
    typeof m.revision === 'string' &&
    m.revision.length > 0 &&
    Array.isArray(m.files)
  );
}

function kpIdFromPath(path: string): string {
  const base = path.split('/').pop() ?? path;
  return base.replace(/\.json$/i, '');
}

function subjectIdFromIndexPath(path: string): string {
  const parts = path.split('/');
  return parts.length >= 3 ? parts[1] : '';
}

async function fetchSnapshotFiles(
  manifest: Manifest,
  baseUrl: string,
  fetchImpl: typeof fetch,
): Promise<ContentSnapshot> {
  const files = manifest.files.filter((f) => f && typeof f.path === 'string');
  const kpFiles = files.filter((f) => f.path.startsWith('kp/') && f.path.endsWith('.json'));
  const questionFiles = files.filter(
    (f) => f.path.startsWith('questions/') && f.path.endsWith('.json'),
  );
  const indexFiles = files.filter((f) => /^subjects\/[^/]+\/index\.json$/.test(f.path));
  const hasSynonyms = files.some((f) => f.path === 'search/synonyms.json');

  const get = <T>(path: string) => fetchJson<T>(fetchImpl, resolveContentUrl(baseUrl, path));

  const [subjectsRaw, synonymsRaw, indexEntries, kpsList, questionLists] = await Promise.all([
    get<unknown>('subjects.json'),
    hasSynonyms
      ? get<SynonymsFile>('search/synonyms.json')
      : Promise.resolve<SynonymsFile>({ version: 1, map: {} }),
    mapLimit(indexFiles, 6, async (f) => {
      const idx = await get<SubjectIndex>(f.path);
      const subjectId = idx && typeof idx.subjectId === 'string' ? idx.subjectId : subjectIdFromIndexPath(f.path);
      return [subjectId, { ...idx, subjectId, chapters: Array.isArray(idx?.chapters) ? idx.chapters : [] }] as const;
    }),
    mapLimit(kpFiles, 6, async (f) => {
      const kp = await get<KnowledgePointDTO>(f.path);
      const id = kp && typeof kp.id === 'string' && kp.id ? kp.id : kpIdFromPath(f.path);
      return { ...kp, id } as KnowledgePointDTO;
    }),
    mapLimit(questionFiles, 4, async (f) => {
      const data = await get<unknown>(f.path);
      const list = Array.isArray(data)
        ? data
        : Array.isArray((data as { questions?: unknown } | null)?.questions)
          ? ((data as { questions: unknown[] }).questions)
          : [];
      return list as QuestionDTO[];
    }),
  ]);

  if (!Array.isArray(subjectsRaw)) {
    throw new Error('subjects.json 格式无效');
  }
  const subjects = (subjectsRaw as SubjectInfo[])
    .filter((s) => s && typeof s.id === 'string')
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const indexes: Record<string, SubjectIndex> = {};
  for (const [subjectId, idx] of indexEntries) {
    if (!subjectId) continue;
    indexes[subjectId] = idx as SubjectIndex;
  }

  const kps: Record<string, KnowledgePointDTO> = {};
  kpsList
    .filter((kp) => kp && typeof kp.id === 'string' && kp.id && typeof kp.title === 'string')
    .sort((a, b) => a.id.localeCompare(b.id))
    .forEach((kp) => {
      kps[kp.id] = kp;
    });

  const questions: Record<string, QuestionDTO> = {};
  questionLists
    .flat()
    .filter((q) => q && typeof q.id === 'string' && q.id && typeof q.stem === 'string')
    .sort((a, b) => a.id.localeCompare(b.id))
    .forEach((q) => {
      questions[q.id] = q;
    });

  const synonyms: SynonymsFile =
    synonymsRaw && typeof synonymsRaw === 'object' && synonymsRaw.map && typeof synonymsRaw.map === 'object'
      ? { version: typeof synonymsRaw.version === 'number' ? synonymsRaw.version : 1, map: synonymsRaw.map }
      : { version: 1, map: {} };

  return { manifest, subjects, indexes, kps, questions, synonyms };
}

/**
 * 加载内容快照（纯函数，可测试）：
 * 1) 取 manifest.json 比对本地缓存 revision；
 * 2) revision 未变 → 直接用缓存；变了或无缓存 → 按 manifest.files 全量拉取并写缓存；
 * 3) manifest/全量拉取失败 → 回退本地缓存（isStale=true）；无缓存 → snapshot=null + error。
 */
export async function loadContentSnapshot(
  options: LoadContentOptions = {},
): Promise<LoadContentResult> {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? CONTENT_BASE_URL);
  const fetchImpl = options.fetchImpl ?? fetch;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const key = cacheKey(baseUrl);
  const cached = readCache(storage, key);

  let manifest: Manifest;
  try {
    const raw = await fetchJson<unknown>(fetchImpl, resolveContentUrl(baseUrl, 'manifest.json'));
    if (!isManifest(raw)) throw new Error('manifest 格式无效');
    manifest = raw;
  } catch (err) {
    if (cached) {
      return {
        snapshot: cached.snapshot,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '内容仓库不可达，已回退本地缓存'),
      };
    }
    return {
      snapshot: null,
      source: null,
      isStale: false,
      error: errorText(err, '内容仓库不可达'),
    };
  }

  if (cached && cached.revision === manifest.revision) {
    return { snapshot: cached.snapshot, source: 'cache', isStale: false, error: null };
  }

  try {
    const snapshot = await fetchSnapshotFiles(manifest, baseUrl, fetchImpl);
    writeCache(storage, key, snapshot);
    return { snapshot, source: 'network', isStale: false, error: null };
  } catch (err) {
    if (cached) {
      return {
        snapshot: cached.snapshot,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '内容更新失败，已回退本地缓存'),
      };
    }
    return {
      snapshot: null,
      source: null,
      isStale: false,
      error: errorText(err, '内容加载失败'),
    };
  }
}

/* ------------------------------------------------------------------ */
/* v2：「专业」知识库加载（docs/08 §1.4 / §5.4）                         */
/* ------------------------------------------------------------------ */

export const KB_CACHE_PREFIX = 'accounting:kb:v1:';

interface KbCacheRecord<T> {
  revision: string;
  savedAt: number;
  data: T;
}

export interface KbLoadOptions {
  /** 默认 CONTENT_BASE_URL（VITE_CONTENT_BASE_URL）。 */
  baseUrl?: string;
  /** 默认全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 默认 window.localStorage；传 null 可禁用缓存。 */
  storage?: ContentStorage | null;
  /** 已知的仓库 revision（例如 loadKbIndex 的返回值）；提供时不再单独拉 manifest.json。 */
  revision?: string;
}

export interface KbLoadResult<T> {
  data: T | null;
  source: ContentSource | null;
  isStale: boolean;
  error: string | null;
  /** 本次数据对应的仓库 revision（缓存回退时为缓存里的 revision）。 */
  revision: string | null;
}

function kbCacheKey(baseUrl: string, part: string): string {
  return `${KB_CACHE_PREFIX}${normalizeBaseUrl(baseUrl) || 'root'}:${part}`;
}

function isKbIndex(value: unknown): value is KbIndex {
  const v = value as Partial<KbIndex> | null;
  return (
    !!v &&
    typeof v === 'object' &&
    typeof v.version === 'string' &&
    Array.isArray(v.sources) &&
    Array.isArray(v.docs)
  );
}

function normalizeKbIndex(raw: KbIndex): KbIndex {
  return {
    version: raw.version || '0',
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
    sources: raw.sources.filter((s) => s && typeof s.id === 'string'),
    docs: raw.docs.filter((d) => d && typeof d.docId === 'string'),
    changelog: Array.isArray(raw.changelog)
      ? raw.changelog.filter((c) => c && typeof c.version === 'string' && typeof c.summary === 'string')
      : [],
  };
}

function isKbDoc(value: unknown): value is KbDoc {
  const v = value as Partial<KbDoc> | null;
  return (
    !!v &&
    typeof v === 'object' &&
    typeof v.docId === 'string' &&
    (typeof v.text === 'string' || Array.isArray(v.sections))
  );
}

function normalizeKbDoc(raw: KbDoc): KbDoc {
  const sections = Array.isArray(raw.sections)
    ? raw.sections.map((s) => ({
        anchor: String(s?.anchor ?? ''),
        heading: String(s?.heading ?? ''),
        text: String(s?.text ?? ''),
      }))
    : [];
  return {
    docId: raw.docId,
    sourceId: typeof raw.sourceId === 'string' ? raw.sourceId : '',
    title: typeof raw.title === 'string' ? raw.title : raw.docId,
    url: typeof raw.url === 'string' ? raw.url : '',
    fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt : '',
    contentType: typeof raw.contentType === 'string' ? raw.contentType : '',
    sha256: typeof raw.sha256 === 'string' ? raw.sha256 : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    sections,
  };
}

function readKbCache<T>(
  storage: ContentStorage | null,
  key: string,
  guard: (value: unknown) => value is T,
): KbCacheRecord<T> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const rec = JSON.parse(raw) as Partial<KbCacheRecord<unknown>> | null;
    if (!rec || typeof rec.revision !== 'string' || !guard(rec.data)) return null;
    return {
      revision: rec.revision,
      savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : 0,
      data: rec.data,
    };
  } catch {
    return null;
  }
}

function writeKbCache<T>(
  storage: ContentStorage | null,
  key: string,
  revision: string,
  data: T,
): void {
  if (!storage) return;
  try {
    const rec: KbCacheRecord<T> = { revision, savedAt: Date.now(), data };
    storage.setItem(key, JSON.stringify(rec));
  } catch {
    /* 配额不足等：忽略，内存数据仍可用 */
  }
}

async function fetchManifestRevision(
  fetchImpl: typeof fetch,
  baseUrl: string,
): Promise<string> {
  const raw = await fetchJson<unknown>(fetchImpl, resolveContentUrl(baseUrl, 'manifest.json'));
  if (!isManifest(raw)) throw new Error('manifest 格式无效');
  return raw.revision;
}

/**
 * 加载「专业」知识库索引 kb/index.json（docs/08 §5.4）：
 * 1) 取 manifest.json 的 revision 比对本地缓存；
 * 2) revision 未变 → 用缓存；变了或无缓存 → 拉 kb/index.json 并写缓存；
 * 3) manifest/索引拉取失败 → 回退本地缓存（isStale=true）；无缓存 → data=null + error。
 */
export async function loadKbIndex(options: KbLoadOptions = {}): Promise<KbLoadResult<KbIndex>> {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? CONTENT_BASE_URL);
  const fetchImpl = options.fetchImpl ?? fetch;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const key = kbCacheKey(baseUrl, 'index');
  const cached = readKbCache<KbIndex>(storage, key, isKbIndex);

  let revision: string;
  try {
    revision = options.revision ?? (await fetchManifestRevision(fetchImpl, baseUrl));
  } catch (err) {
    if (cached) {
      return {
        data: cached.data,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '内容仓库不可达，已回退本地缓存'),
        revision: cached.revision,
      };
    }
    return {
      data: null,
      source: null,
      isStale: false,
      error: errorText(err, '内容仓库不可达'),
      revision: null,
    };
  }

  if (cached && cached.revision === revision) {
    return { data: cached.data, source: 'cache', isStale: false, error: null, revision };
  }

  try {
    const raw = await fetchJson<unknown>(fetchImpl, resolveContentUrl(baseUrl, 'kb/index.json'));
    if (!isKbIndex(raw)) throw new Error('kb/index.json 格式无效');
    const data = normalizeKbIndex(raw);
    writeKbCache(storage, key, revision, data);
    return { data, source: 'network', isStale: false, error: null, revision };
  } catch (err) {
    if (cached) {
      return {
        data: cached.data,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '知识库更新失败，已回退本地缓存'),
        revision: cached.revision,
      };
    }
    return {
      data: null,
      source: null,
      isStale: false,
      error: errorText(err, '知识库加载失败'),
      revision: null,
    };
  }
}

/**
 * 加载「专业」知识库原文文档 kb/docs/<docId>.json（docs/08 §5.4）：
 * 缓存与 revision 失效策略同 loadKbIndex；传入 options.revision 可省去 manifest 请求。
 */
export async function loadKbDoc(
  docId: string,
  options: KbLoadOptions = {},
): Promise<KbLoadResult<KbDoc>> {
  const id = (docId ?? '').trim();
  if (!id) {
    return { data: null, source: null, isStale: false, error: '文档 ID 为空', revision: null };
  }
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? CONTENT_BASE_URL);
  const fetchImpl = options.fetchImpl ?? fetch;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const key = kbCacheKey(baseUrl, `doc:${id}`);
  const cached = readKbCache<KbDoc>(storage, key, isKbDoc);

  let revision: string;
  try {
    revision = options.revision ?? (await fetchManifestRevision(fetchImpl, baseUrl));
  } catch (err) {
    if (cached) {
      return {
        data: cached.data,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '内容仓库不可达，已回退本地缓存'),
        revision: cached.revision,
      };
    }
    return {
      data: null,
      source: null,
      isStale: false,
      error: errorText(err, '内容仓库不可达'),
      revision: null,
    };
  }

  if (cached && cached.revision === revision) {
    return { data: cached.data, source: 'cache', isStale: false, error: null, revision };
  }

  try {
    const raw = await fetchJson<unknown>(
      fetchImpl,
      resolveContentUrl(baseUrl, `kb/docs/${encodeURIComponent(id)}.json`),
    );
    if (!isKbDoc(raw)) throw new Error('文档格式无效');
    const data = normalizeKbDoc({ ...raw, docId: raw.docId || id });
    writeKbCache(storage, key, revision, data);
    return { data, source: 'network', isStale: false, error: null, revision };
  } catch (err) {
    if (cached) {
      return {
        data: cached.data,
        source: 'cache-fallback',
        isStale: true,
        error: errorText(err, '文档更新失败，已回退本地缓存'),
        revision: cached.revision,
      };
    }
    return {
      data: null,
      source: null,
      isStale: false,
      error: errorText(err, '文档加载失败'),
      revision: null,
    };
  }
}

/* ------------------------------------------------------------------ */
/* 模块级 store + useContent                                           */
/* ------------------------------------------------------------------ */

const listeners = new Set<() => void>();
let storeOptions: LoadContentOptions | null = null;
let inFlight: Promise<void> | null = null;
let generation = 0;
let onlineBound = false;

function refreshNoop(): void {}

let state: ContentState = {
  status: 'idle',
  snapshot: null,
  error: null,
  isStale: false,
  isRefreshing: false,
  refresh: refreshNoop,
  reload: refreshNoop,
};

function setState(next: ContentState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : '未知错误';
}

function runLoad(): Promise<void> {
  if (inFlight) return inFlight;
  const gen = ++generation;

  setState({
    ...state,
    status: state.snapshot ? 'ready' : 'loading',
    isRefreshing: true,
    error: state.snapshot ? null : state.error,
    refresh,
    reload: refresh,
  });

  inFlight = (async () => {
    try {
      const result = await loadContentSnapshot(storeOptions ?? {});
      if (gen !== generation) return;
      if (result.snapshot) {
        setState({
          status: 'ready',
          snapshot: result.snapshot,
          error: result.error,
          isStale: result.isStale,
          isRefreshing: false,
          refresh,
          reload: refresh,
        });
      } else {
        setState({
          status: 'error',
          snapshot: null,
          error: result.error ?? '内容加载失败',
          isStale: false,
          isRefreshing: false,
          refresh,
          reload: refresh,
        });
      }
    } catch (err) {
      if (gen !== generation) return;
      setState({
        status: state.snapshot ? 'ready' : 'error',
        snapshot: state.snapshot,
        error: errorMessage(err),
        isStale: !!state.snapshot,
        isRefreshing: false,
        refresh,
        reload: refresh,
      });
    } finally {
      if (gen === generation) inFlight = null;
    }
  })();

  return inFlight;
}

/** 手动刷新：重新拉 manifest，revision 变化时重拉全量内容。 */
export function refresh(): void {
  void runLoad();
}

function ensureLoaded(): void {
  if (state.status === 'idle' && !inFlight) void runLoad();
}

function handleOnline(): void {
  if (state.status === 'error' || state.isStale) refresh();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!onlineBound && typeof window !== 'undefined') {
    onlineBound = true;
    window.addEventListener('online', handleOnline);
  }
  ensureLoaded();
  return () => {
    listeners.delete(listener);
  };
}

function getState(): ContentState {
  return state;
}

/**
 * 内容加载 hook（05 §7）：
 * 返回 {status, snapshot, error, isStale, isRefreshing, refresh, reload}。
 */
export function useContent(): ContentState {
  const snapshot = useSyncExternalStore(subscribe, getState, getState);
  useEffect(() => {
    ensureLoaded();
  }, []);
  return snapshot;
}

/* ------------------------------------------------------------------ */
/* 测试辅助                                                            */
/* ------------------------------------------------------------------ */

export function getContentState(): ContentState {
  return state;
}

/** 仅测试使用：配置加载器的依赖（baseUrl / fetch / storage）。 */
export function __configureContentForTests(options: LoadContentOptions | null): void {
  storeOptions = options;
}

/** 仅测试使用：重置模块级 store（不清理 localStorage，清理请由测试自行负责）。 */
export function __resetContentForTests(): void {
  generation += 1;
  inFlight = null;
  storeOptions = null;
  setState({
    status: 'idle',
    snapshot: null,
    error: null,
    isStale: false,
    isRefreshing: false,
    refresh: refreshNoop,
    reload: refreshNoop,
  });
}

/* ------------------------------------------------------------------ */
/* 易错点聚合（05 §3 RightPanel）                                       */
/* ------------------------------------------------------------------ */

export interface KpErrorAggregate {
  kpId: string;
  /** 该 KP 下题目聚合错误率（wrong / attempts，0..1）。 */
  errorRate: number;
  /** 聚合作答次数。 */
  attempts: number;
  /** 聚合答错次数。 */
  wrong: number;
  /** 统计到的题目数。 */
  questionCount: number;
}

/**
 * aggregateErrorByKp：把 `/api/stats/questions` 的题目统计按 KP 聚合，返回错误率最高的 top N。
 * - 题目 → KP 的映射来自内容快照（snapshot.questions[questionId].kpIds）；
 * - 未作答（attempts<=0）的题目不参与；内容里找不到的题目跳过；
 * - 排序：errorRate 降序 → attempts 降序 → kpId 升序，保证结果稳定。
 */
export function aggregateErrorByKp(
  stats: QuestionStat[] | null | undefined,
  snapshot: ContentSnapshot | null | undefined,
  limit = 10,
): KpErrorAggregate[] {
  if (!stats || stats.length === 0 || !snapshot) return [];
  const acc = new Map<string, { attempts: number; wrong: number; questions: number }>();
  for (const stat of stats) {
    const question = snapshot.questions?.[stat.questionId];
    if (!question || !Array.isArray(question.kpIds) || question.kpIds.length === 0) continue;
    const attempts = stat.attempts > 0 ? stat.attempts : 0;
    if (attempts === 0) continue;
    const wrongRaw = stat.wrong > 0 ? stat.wrong : 0;
    const wrong = Math.min(wrongRaw, attempts);
    for (const kpId of question.kpIds) {
      const entry = acc.get(kpId) ?? { attempts: 0, wrong: 0, questions: 0 };
      entry.attempts += attempts;
      entry.wrong += wrong;
      entry.questions += 1;
      acc.set(kpId, entry);
    }
  }
  const rows: KpErrorAggregate[] = [];
  for (const [kpId, entry] of acc) {
    rows.push({
      kpId,
      errorRate: entry.attempts > 0 ? entry.wrong / entry.attempts : 0,
      attempts: entry.attempts,
      wrong: entry.wrong,
      questionCount: entry.questions,
    });
  }
  rows.sort((a, b) => {
    if (b.errorRate !== a.errorRate) return b.errorRate - a.errorRate;
    if (b.attempts !== a.attempts) return b.attempts - a.attempts;
    return a.kpId < b.kpId ? -1 : a.kpId > b.kpId ? 1 : 0;
  });
  return rows.slice(0, Math.max(0, limit));
}
