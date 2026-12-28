import '@testing-library/jest-dom/vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  KnowledgePointDTO,
  Manifest,
  QuestionDTO,
  SubjectsFile,
  SubjectIndex,
  SynonymsFile,
} from '@accounting/contracts';
import {
  CONTENT_CACHE_PREFIX,
  __configureContentForTests,
  __resetContentForTests,
  aggregateErrorByKp,
  getContentState,
  loadContentSnapshot,
  normalizeBaseUrl,
  refresh,
  resolveContentUrl,
  useContent,
} from '../content';
import type { ContentStorage } from '../content';

afterEach(() => {
  cleanup();
  __resetContentForTests();
  __configureContentForTests(null);
  vi.restoreAllMocks();
});

/* ------------------------------ 夹具 ------------------------------ */

const SUBJECTS: SubjectsFile = [
  { id: 'accounting', title: '会计', order: 1, role: 'main' },
  { id: 'tax', title: '税法', order: 2, role: 'main' },
];

const INDEX_ACC: SubjectIndex = {
  subjectId: 'accounting',
  chapters: [{ id: 'ch1', title: '总论', order: 1, kpIds: ['kp-acc-1'] }],
};

const KP_ACC_1: KnowledgePointDTO = {
  id: 'kp-acc-1',
  subject: 'accounting',
  title: '会计基本假设',
  chapterId: 'ch1',
  parentId: null,
  order: 1,
  summary: '会计主体、持续经营、会计分期、货币计量',
  blocks: [{ kind: 'text', text: '会计基本假设包括……' }],
  examWeight: 0.8,
  tags: ['假设'],
  sources: [{ sourceId: 'src-1', locator: '教材 P1' }],
  confidence: {
    score: 0.8,
    dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
    level: 'verified',
    computedAt: '2026-12-01T00:00:00.000Z',
  },
  status: 'published',
  updatedAt: '2026-12-01T00:00:00.000Z',
  aliases: [],
  sectionId: null,
  examVariants: [],
  examples: [],
  relations: [],
  quotes: [],
};

function makeQuestion(id: string, kpIds: string[]): QuestionDTO {
  return {
    id,
    subject: 'accounting',
    kpIds,
    type: 'single',
    stem: `题干 ${id}`,
    options: [
      { key: 'A', text: '选项 A' },
      { key: 'B', text: '选项 B' },
    ],
    answer: ['A'],
    explanation: '解析',
    difficulty: 0.5,
    expectedSeconds: 60,
    examWeight: 0.7,
    examRefs: [],
    sources: [{ sourceId: 'src-1', locator: 'P1' }],
    confidence: {
      score: 0.8,
      dims: { sourceLevel: 0.8, examCorroboration: 0.8, timeliness: 0.8, crossSource: 0.8 },
      level: 'verified',
      computedAt: '2026-12-01T00:00:00.000Z',
    },
    status: 'published',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

const SYNONYMS: SynonymsFile = { version: 1, map: { 会计主体: ['核算主体'] } };

function makeManifest(revision: string): Manifest {
  const file = (path: string) => ({ path, sha256: `sha-${revision}-${path}`.padEnd(8, '0'), bytes: 10 });
  return {
    schemaVersion: 1,
    revision,
    builtAt: '2026-12-20T00:00:00.000Z',
    counts: { subjects: 2, kps: 1, questions: 2 },
    files: [
      file('subjects.json'),
      file('subjects/accounting/index.json'),
      file('kp/accounting/kp-acc-1.json'),
      file('questions/accounting/2026-12.json'),
      file('search/synonyms.json'),
    ],
  };
}

interface FixtureRev {
  revision: string;
  kpTitle: string;
}

function buildServer(rev: FixtureRev) {
  const r = rev.revision;
  const kp: KnowledgePointDTO = { ...KP_ACC_1, title: rev.kpTitle };
  const questions = { questions: [makeQuestion('q1', ['kp-acc-1']), makeQuestion('q2', ['kp-acc-1'])] };
  const map: Record<string, unknown> = {
    'manifest.json': makeManifest(r),
    'subjects.json': SUBJECTS,
    'subjects/accounting/index.json': INDEX_ACC,
    'kp/accounting/kp-acc-1.json': kp,
    'questions/accounting/2026-12.json': questions,
    'search/synonyms.json': SYNONYMS,
  };
  return map;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function makeFetch(map: Record<string, unknown>, opts: { fail?: string | string[]; calls?: string[] } = {}) {
  const failSet = new Set(Array.isArray(opts.fail) ? opts.fail : opts.fail ? [opts.fail] : []);
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const path = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '').replace(/^content\//, '').split('?')[0];
    opts.calls?.push(path);
    if (failSet.has(path) || failSet.has('*')) throw new TypeError(`network down: ${path}`);
    if (!(path in map)) return jsonResponse({ error: 'not found' }, 404);
    return jsonResponse(map[path]);
  });
}

function memoryStorage(): ContentStorage & { dump: () => Record<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
    dump: () => Object.fromEntries(data),
  };
}

const BASE = 'https://cpa.example/content';

/* ------------------------------ 纯函数 ------------------------------ */

describe('URL 规范化', () => {
  it('normalizeBaseUrl 去掉末尾斜杠', () => {
    expect(normalizeBaseUrl(' https://cpa.example/content/// ')).toBe('https://cpa.example/content');
    expect(normalizeBaseUrl('')).toBe('');
  });

  it('resolveContentUrl 拼接 base 与相对路径；空 base 回退站点根', () => {
    expect(resolveContentUrl('https://cpa.example/content/', 'manifest.json')).toBe('https://cpa.example/content/manifest.json');
    expect(resolveContentUrl('', '/subjects.json')).toBe('/subjects.json');
  });
});

/* ------------------------------ 加载器 ------------------------------ */

describe('loadContentSnapshot', () => {
  it('首次加载：按 manifest.files 拉全量并返回 network 源，同时写缓存', async () => {
    const storage = memoryStorage();
    const calls: string[] = [];
    const fetchImpl = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }), { calls });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage });

    expect(res.source).toBe('network');
    expect(res.isStale).toBe(false);
    expect(res.error).toBeNull();
    expect(res.snapshot).not.toBeNull();
    const snap = res.snapshot!;
    expect(snap.manifest.revision).toBe('r1');
    expect(snap.subjects.map((s) => s.id)).toEqual(['accounting', 'tax']);
    expect(snap.indexes.accounting.chapters[0].kpIds).toEqual(['kp-acc-1']);
    expect(snap.kps['kp-acc-1'].title).toBe('标题 v1');
    expect(Object.keys(snap.questions).sort()).toEqual(['q1', 'q2']);
    expect(snap.synonyms.map['会计主体']).toEqual(['核算主体']);
    // manifest 恰好拉一次，其余文件各一次
    expect(calls.filter((c) => c === 'manifest.json')).toHaveLength(1);
    expect(calls).toContain('subjects.json');
    expect(calls).toContain('kp/accounting/kp-acc-1.json');
    expect(calls).toContain('questions/accounting/2026-12.json');
    expect(calls).not.toContain('subjects/tax/index.json');
    // 写缓存
    const cacheKeys = Object.keys(storage.dump());
    expect(cacheKeys).toEqual([`${CONTENT_CACHE_PREFIX}${BASE}`]);
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BASE}/manifest.json`,
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('revision 未变：只用缓存，仅拉 manifest.json', async () => {
    const storage = memoryStorage();
    const fetch1 = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch1 as unknown as typeof fetch, storage });

    const calls: string[] = [];
    const fetch2 = makeFetch(buildServer({ revision: 'r1', kpTitle: '不该被用到' }), { calls });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch2 as unknown as typeof fetch, storage });

    expect(res.source).toBe('cache');
    expect(res.isStale).toBe(false);
    expect(calls).toEqual(['manifest.json']);
    expect(res.snapshot!.kps['kp-acc-1'].title).toBe('标题 v1');
  });

  it('revision 变更：重拉全量并覆盖缓存', async () => {
    const storage = memoryStorage();
    const fetch1 = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch1 as unknown as typeof fetch, storage });

    const calls: string[] = [];
    const fetch2 = makeFetch(buildServer({ revision: 'r2', kpTitle: '标题 v2' }), { calls });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch2 as unknown as typeof fetch, storage });

    expect(res.source).toBe('network');
    expect(res.snapshot!.manifest.revision).toBe('r2');
    expect(res.snapshot!.kps['kp-acc-1'].title).toBe('标题 v2');
    expect(calls).toContain('kp/accounting/kp-acc-1.json');
    // 缓存已更新
    const cached = JSON.parse(storage.dump()[`${CONTENT_CACHE_PREFIX}${BASE}`]);
    expect(cached.revision).toBe('r2');
    expect(cached.snapshot.kps['kp-acc-1'].title).toBe('标题 v2');
  });

  it('断网（manifest 失败）且有缓存：回退缓存，isStale=true 并带 error', async () => {
    const storage = memoryStorage();
    const fetch1 = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch1 as unknown as typeof fetch, storage });

    const fetch2 = makeFetch({}, { fail: '*' });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch2 as unknown as typeof fetch, storage });

    expect(res.source).toBe('cache-fallback');
    expect(res.isStale).toBe(true);
    expect(res.error).toBeTruthy();
    expect(res.snapshot!.kps['kp-acc-1'].title).toBe('标题 v1');
  });

  it('断网且无缓存：snapshot=null + error', async () => {
    const storage = memoryStorage();
    const fetchImpl = makeFetch({}, { fail: '*' });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage });
    expect(res.snapshot).toBeNull();
    expect(res.source).toBeNull();
    expect(res.isStale).toBe(false);
    expect(res.error).toBeTruthy();
  });

  it('revision 变更但部分文件拉取失败：回退旧缓存（不回写半成品）', async () => {
    const storage = memoryStorage();
    const fetch1 = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch1 as unknown as typeof fetch, storage });

    const fetch2 = makeFetch(buildServer({ revision: 'r2', kpTitle: '标题 v2' }), {
      fail: 'kp/accounting/kp-acc-1.json',
    });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetch2 as unknown as typeof fetch, storage });

    expect(res.source).toBe('cache-fallback');
    expect(res.isStale).toBe(true);
    expect(res.snapshot!.manifest.revision).toBe('r1');
    expect(res.snapshot!.kps['kp-acc-1'].title).toBe('标题 v1');
    // 缓存未被半成品覆盖
    const cached = JSON.parse(storage.dump()[`${CONTENT_CACHE_PREFIX}${BASE}`]);
    expect(cached.revision).toBe('r1');
  });

  it('损坏的缓存记录被忽略，走网络重新加载', async () => {
    const storage = memoryStorage();
    storage.setItem(`${CONTENT_CACHE_PREFIX}${BASE}`, '{not json');
    const fetchImpl = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage });
    expect(res.source).toBe('network');
    expect(res.snapshot!.kps['kp-acc-1'].title).toBe('标题 v1');
  });

  it('manifest 格式无效视为失败', async () => {
    const storage = memoryStorage();
    const fetchImpl = makeFetch({ 'manifest.json': { revision: '', files: 'nope' } });
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage });
    expect(res.snapshot).toBeNull();
    expect(res.error).toBeTruthy();
  });

  it('storage=null 时不写缓存也不读缓存', async () => {
    const fetchImpl = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    const res = await loadContentSnapshot({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage: null });
    expect(res.source).toBe('network');
    expect(res.snapshot).not.toBeNull();
  });

  it('空 base（站点根）：请求以 / 开头且缓存键区分 root', async () => {
    const storage = memoryStorage();
    const fetchImpl = makeFetch(buildServer({ revision: 'r1', kpTitle: '标题 v1' }));
    const res = await loadContentSnapshot({ baseUrl: '', fetchImpl: fetchImpl as unknown as typeof fetch, storage });
    expect(res.source).toBe('network');
    expect(fetchImpl).toHaveBeenCalledWith('/manifest.json', expect.anything());
    expect(Object.keys(storage.dump())).toEqual([`${CONTENT_CACHE_PREFIX}root`]);
  });
});

/* ------------------------------ useContent store ------------------------------ */

describe('useContent / refresh', () => {
  it('挂载时自动加载，状态 idle → ready，refresh 在 revision 变更后拉到新内容', async () => {
    const storage = memoryStorage();
    let rev: FixtureRev = { revision: 'r1', kpTitle: '标题 v1' };
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const path = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '').replace(/^content\//, '');
      return jsonResponse(buildServer(rev)[path] ?? { error: 'nf' }, path in buildServer(rev) ? 200 : 404);
    });
    __configureContentForTests({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      storage,
    });

    const { result } = renderHook(() => useContent());
    expect(getContentState().status === 'loading' || getContentState().status === 'ready').toBe(true);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.snapshot?.kps['kp-acc-1'].title).toBe('标题 v1');
    expect(result.current.error).toBeNull();
    expect(typeof result.current.reload).toBe('function');
    expect(typeof result.current.refresh).toBe('function');

    // revision 变更后手动刷新
    rev = { revision: 'r2', kpTitle: '标题 v2' };
    act(() => {
      refresh();
    });
    await waitFor(() => expect(result.current.snapshot?.kps['kp-acc-1'].title).toBe('标题 v2'));
    expect(result.current.status).toBe('ready');
    expect(result.current.snapshot?.manifest.revision).toBe('r2');
  });

  it('无缓存且网络失败：status=error 并可展示 error 文案', async () => {
    __configureContentForTests({
      baseUrl: BASE,
      fetchImpl: makeFetch({}, { fail: '*' }) as unknown as typeof fetch,
      storage: memoryStorage(),
    });
    const { result } = renderHook(() => useContent());
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.snapshot).toBeNull();
    expect(result.current.error).toBeTruthy();
  });

  it('已有快照后刷新失败：保留快照并标记 isStale（不崩）', async () => {
    const storage = memoryStorage();
    let down = false;
    const server = buildServer({ revision: 'r1', kpTitle: '标题 v1' });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const path = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '').replace(/^content\//, '');
      if (down) throw new TypeError('offline');
      return jsonResponse(server[path] ?? { error: 'nf' }, path in server ? 200 : 404);
    });
    __configureContentForTests({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, storage });
    const { result } = renderHook(() => useContent());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    down = true;
    act(() => {
      refresh();
    });
    await waitFor(() => expect(result.current.isStale).toBe(true));
    expect(result.current.status).toBe('ready');
    expect(result.current.snapshot?.kps['kp-acc-1'].title).toBe('标题 v1');
    expect(result.current.error).toBeTruthy();
  });
});

/* ------------------------------ aggregateErrorByKp ------------------------------ */

describe('aggregateErrorByKp', () => {
  const snapshot = {
    manifest: makeManifest('r1'),
    subjects: SUBJECTS,
    indexes: { accounting: INDEX_ACC },
    kps: {
      'kp-acc-1': KP_ACC_1,
      'kp-acc-2': { ...KP_ACC_1, id: 'kp-acc-2', title: '会计信息质量要求' },
    },
    questions: {
      q1: makeQuestion('q1', ['kp-acc-1']),
      q2: makeQuestion('q2', ['kp-acc-1']),
      q3: makeQuestion('q3', ['kp-acc-2']),
      q4: makeQuestion('q4', ['kp-acc-2', 'kp-acc-1']),
    },
    synonyms: SYNONYMS,
  };

  it('按 KP 聚合 attempts/wrong 并计算 errorRate，过滤未作答题与未知题目', () => {
    const rows = aggregateErrorByKp(
      [
        { questionId: 'q1', attempts: 4, wrong: 3, errorRate: 0.75, lastWrongAt: null },
        { questionId: 'q2', attempts: 2, wrong: 1, errorRate: 0.5, lastWrongAt: null },
        { questionId: 'q3', attempts: 0, wrong: 0, errorRate: 0, lastWrongAt: null },
        { questionId: 'q4', attempts: 5, wrong: 1, errorRate: 0.2, lastWrongAt: null },
        { questionId: 'missing', attempts: 10, wrong: 9, errorRate: 0.9, lastWrongAt: null },
      ],
      snapshot,
    );
    const byId = Object.fromEntries(rows.map((r) => [r.kpId, r]));
    // kp-acc-1: q1(4/3) + q2(2/1) + q4(5/1) = attempts 11, wrong 5
    expect(byId['kp-acc-1']).toMatchObject({ attempts: 11, wrong: 5, questionCount: 3 });
    expect(byId['kp-acc-1'].errorRate).toBeCloseTo(5 / 11);
    // kp-acc-2: q4(5/1)，q3 未作答被过滤
    expect(byId['kp-acc-2']).toMatchObject({ attempts: 5, wrong: 1, questionCount: 1 });
    expect(byId['kp-acc-2'].errorRate).toBeCloseTo(0.2);
    // 排序：错误率降序
    expect(rows.map((r) => r.kpId)).toEqual(['kp-acc-1', 'kp-acc-2']);
  });

  it('空输入、无快照、空统计返回空数组', () => {
    expect(aggregateErrorByKp(null, snapshot)).toEqual([]);
    expect(aggregateErrorByKp([], snapshot)).toEqual([]);
    expect(
      aggregateErrorByKp([{ questionId: 'q1', attempts: 1, wrong: 1, errorRate: 1, lastWrongAt: null }], null),
    ).toEqual([]);
  });

  it('limit 生效', () => {
    const stats = [
      { questionId: 'q1', attempts: 1, wrong: 1, errorRate: 1, lastWrongAt: null },
      { questionId: 'q3', attempts: 1, wrong: 1, errorRate: 1, lastWrongAt: null },
    ];
    const rows = aggregateErrorByKp(stats, snapshot, 1);
    expect(rows).toHaveLength(1);
  });
});
