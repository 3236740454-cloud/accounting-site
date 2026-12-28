import { describe, expect, it, vi } from 'vitest';
import { KB_CACHE_PREFIX, loadKbDoc, loadKbIndex } from '../../../lib/content';
import type { ContentStorage } from '../../../lib/content';

interface FakeRoute {
  status?: number;
  body?: unknown;
}

function memoryStorage(): ContentStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

/** 可变的假 CDN：routes 可按需改 body/status；返回完整 URL 调用记录。 */
function makeCdn() {
  const routes: Record<string, FakeRoute> = {};
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const route = routes[url];
    if (!route) {
      return {
        ok: false,
        status: 404,
        json: async () => ({}),
      } as unknown as Response;
    }
    const status = route.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => route.body,
    } as unknown as Response;
  });
  return { routes, calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const BASE = 'https://cdn.example.test/content';
const URL_MANIFEST = `${BASE}/manifest.json`;
const URL_INDEX = `${BASE}/kb/index.json`;
const URL_DOC = (id: string) => `${BASE}/kb/docs/${encodeURIComponent(id)}.json`;

const MANIFEST = (revision: string) => ({ revision, files: [] });

const INDEX = (version: string) => ({
  version,
  generatedAt: '2026-12-20T00:00:00.000Z',
  sources: [
    {
      id: 'src-cas',
      title: '企业会计准则',
      publisher: '财政部',
      kind: 'standard',
      tier: 1,
      url: 'https://example.com/cas',
      accessedAt: '2026-12-01T00:00:00.000Z',
      licenseNote: '公开文件',
    },
  ],
  docs: [
    {
      docId: 'doc-cas',
      sourceId: 'src-cas',
      title: '企业会计准则——基本准则',
      url: 'https://example.com/cas/1',
      bytes: 2048,
      sha256: 'a'.repeat(64),
    },
  ],
  changelog: [{ version, date: '2026-12-20', summary: '快照更新' }],
});

const DOC = (docId: string, title: string) => ({
  docId,
  sourceId: 'src-cas',
  title,
  url: 'https://example.com/cas/1',
  fetchedAt: '2026-12-10T08:00:00.000Z',
  contentType: 'text/plain',
  sha256: 'a'.repeat(64),
  text: '第一章 总则',
  sections: [{ anchor: 'ch1', heading: '第一章 总则', text: '为了规范企业会计确认、计量和报告行为。' }],
});

describe('loadKbIndex（lib/content.ts v2）', () => {
  it('首次加载：先拉 manifest 再拉 kb/index.json，写缓存并返回 network', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };

    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });

    expect(res.source).toBe('network');
    expect(res.isStale).toBe(false);
    expect(res.error).toBeNull();
    expect(res.revision).toBe('r1');
    expect(res.data?.version).toBe('1.0.0');
    expect(res.data?.sources).toHaveLength(1);
    expect(res.data?.docs[0].docId).toBe('doc-cas');
    expect(cdn.calls).toEqual([URL_MANIFEST, URL_INDEX]);
    const keys = Object.keys(storage.dump());
    expect(keys.some((k) => k.startsWith(KB_CACHE_PREFIX) && k.endsWith(':index'))).toBe(true);
  });

  it('revision 未变：命中缓存，不再请求 kb/index.json', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };

    const first = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(first.source).toBe('network');
    cdn.calls.length = 0;

    const second = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(second.source).toBe('cache');
    expect(second.isStale).toBe(false);
    expect(second.error).toBeNull();
    expect(second.data?.version).toBe('1.0.0');
    expect(second.revision).toBe('r1');
    expect(cdn.calls).toEqual([URL_MANIFEST]);
  });

  it('revision 变化：重新拉取 kb/index.json 并覆盖缓存', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };
    await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });

    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r2') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.1.0') };
    cdn.calls.length = 0;
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.source).toBe('network');
    expect(res.revision).toBe('r2');
    expect(res.data?.version).toBe('1.1.0');
    expect(cdn.calls).toEqual([URL_MANIFEST, URL_INDEX]);

    // 第三次（revision 仍 r2）→ 缓存里已是 1.1.0
    cdn.calls.length = 0;
    const third = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(third.source).toBe('cache');
    expect(third.data?.version).toBe('1.1.0');
  });

  it('传入已知 revision 时跳过 manifest 请求', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage, revision: 'r9' });
    expect(res.source).toBe('network');
    expect(res.revision).toBe('r9');
    expect(cdn.calls).toEqual([URL_INDEX]);
  });

  it('manifest 失败但有缓存 → cache-fallback + isStale', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };
    await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });

    // 模拟断网：全部 404
    delete cdn.routes[URL_MANIFEST];
    delete cdn.routes[URL_INDEX];
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.source).toBe('cache-fallback');
    expect(res.isStale).toBe(true);
    expect(res.data?.version).toBe('1.0.0');
    expect(res.revision).toBe('r1');
    expect(res.error).toContain('已回退本地缓存');
  });

  it('无缓存且 manifest 失败 → data=null + error，不写缓存', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.data).toBeNull();
    expect(res.source).toBeNull();
    expect(res.isStale).toBe(false);
    expect(res.error).toContain('内容仓库不可达');
    expect(Object.keys(storage.dump())).toHaveLength(0);
  });

  it('kb/index.json 拉取失败但有缓存 → cache-fallback（更新失败）', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };
    await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });

    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r2') };
    cdn.routes[URL_INDEX] = { status: 500 };
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.source).toBe('cache-fallback');
    expect(res.isStale).toBe(true);
    expect(res.data?.version).toBe('1.0.0');
    expect(res.revision).toBe('r1');
    expect(res.error).toContain('知识库更新失败，已回退本地缓存');
  });

  it('kb/index.json 格式无效且无缓存 → data=null + error', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: { version: '1.0.0' } };
    const res = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.data).toBeNull();
    expect(res.error).toContain('kb/index.json 格式无效');
  });

  it('storage=null 时禁用缓存：每次都走网络', async () => {
    const cdn = makeCdn();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_INDEX] = { body: INDEX('1.0.0') };
    const a = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage: null });
    const b = await loadKbIndex({ baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage: null });
    expect(a.source).toBe('network');
    expect(b.source).toBe('network');
    expect(cdn.calls.filter((u) => u === URL_INDEX)).toHaveLength(2);
  });
});

describe('loadKbDoc（lib/content.ts v2）', () => {
  it('首次加载文档：写缓存并返回 network；revision 未变时走缓存', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_DOC('doc-cas')] = { body: DOC('doc-cas', '基本准则') };

    const res = await loadKbDoc('doc-cas', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.source).toBe('network');
    expect(res.revision).toBe('r1');
    expect(res.data?.title).toBe('基本准则');
    expect(res.data?.sections[0].anchor).toBe('ch1');
    expect(cdn.calls).toEqual([URL_MANIFEST, URL_DOC('doc-cas')]);

    cdn.calls.length = 0;
    const cached = await loadKbDoc('doc-cas', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(cached.source).toBe('cache');
    expect(cached.data?.title).toBe('基本准则');
    expect(cdn.calls).toEqual([URL_MANIFEST]);
  });

  it('空 docId → error「文档 ID 为空」，不发任何请求', async () => {
    const cdn = makeCdn();
    const res = await loadKbDoc('   ', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage: null });
    expect(res.data).toBeNull();
    expect(res.error).toBe('文档 ID 为空');
    expect(cdn.calls).toHaveLength(0);
  });

  it('传入 revision 时跳过 manifest；revision 变化后重新拉取', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_DOC('doc-cas')] = { body: DOC('doc-cas', '基本准则') };
    const first = await loadKbDoc('doc-cas', {
      baseUrl: BASE,
      fetchImpl: cdn.fetchImpl,
      storage,
      revision: 'r1',
    });
    expect(first.source).toBe('network');
    expect(cdn.calls).toEqual([URL_DOC('doc-cas')]);

    cdn.routes[URL_DOC('doc-cas')] = { body: DOC('doc-cas', '基本准则（修订）') };
    const second = await loadKbDoc('doc-cas', {
      baseUrl: BASE,
      fetchImpl: cdn.fetchImpl,
      storage,
      revision: 'r2',
    });
    expect(second.source).toBe('network');
    expect(second.data?.title).toBe('基本准则（修订）');
    expect(second.revision).toBe('r2');
  });

  it('文档拉取失败但有缓存 → cache-fallback + isStale；无缓存 → data=null + error', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_DOC('doc-cas')] = { body: DOC('doc-cas', '基本准则') };
    await loadKbDoc('doc-cas', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });

    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r2') };
    delete cdn.routes[URL_DOC('doc-cas')];
    const fallback = await loadKbDoc('doc-cas', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(fallback.source).toBe('cache-fallback');
    expect(fallback.isStale).toBe(true);
    expect(fallback.data?.title).toBe('基本准则');
    expect(fallback.error).toContain('文档更新失败，已回退本地缓存');

    const noCache = await loadKbDoc('doc-other', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(noCache.data).toBeNull();
    expect(noCache.error).toContain('文档加载失败');
  });

  it('文档格式无效 → data=null + error「文档格式无效」', async () => {
    const cdn = makeCdn();
    const storage = memoryStorage();
    cdn.routes[URL_MANIFEST] = { body: MANIFEST('r1') };
    cdn.routes[URL_DOC('doc-bad')] = { body: { hello: 'world' } };
    const res = await loadKbDoc('doc-bad', { baseUrl: BASE, fetchImpl: cdn.fetchImpl, storage });
    expect(res.data).toBeNull();
    expect(res.error).toContain('文档格式无效');
  });
});
