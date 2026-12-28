import { describe, expect, it, vi } from 'vitest';
import {
  FeynmanNoteCreateResponseSchema,
  FeynmanNotesResponseSchema,
  FeynmanReviewResponseSchema,
  FeynmanNoteSchema,
} from '@accounting/contracts';
import { parseFeynmanReviewContent } from '../src/llm';
import { createHarness, SAMPLE_CANDIDATES } from './helpers';

const REVIEW_FIXTURE = {
  score: 82,
  verdict: 'solid' as const,
  strengths: ['抓住基本假设的定义'],
  gaps: ['遗漏权责发生制的例外'],
  suggestions: ['补充例子说明'],
  model: 'mock-model',
};

const VALID_BODY = {
  kpId: 'kp.acc.1',
  kpTitle: '会计基本假设',
  kpSummary: '会计基本假设包括会计主体、持续经营、会计分期、货币计量。',
  text: '会计基本假设是会计确认、计量和报告的前提……',
};

const ENV_WITH_KEY = {
  FEYNMAN_LLM_BASE_URL: 'https://llm.test/v1',
  FEYNMAN_LLM_API_KEY: 'test-key',
  FEYNMAN_LLM_MODEL: 'mock-model',
};

function chatCompletion(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('v2 费曼：parseFeynmanReviewContent 健壮解析', () => {
  it('剥 ```json 围栏 + 首尾噪声截取；score 取整夹紧、verdict 非法按分数推导、数组清洗', () => {
    const fenced = '```json\n{"score":88,"verdict":"bogus","strengths":[" 讲对定义 ","",1],"gaps":"不是数组","suggestions":["补例子"]}\n```';
    expect(parseFeynmanReviewContent(fenced, 'm1')).toEqual({
      score: 88,
      verdict: 'solid',
      strengths: ['讲对定义'],
      gaps: [],
      suggestions: ['补例子'],
      model: 'm1',
    });
    const noisy = '好的，结果如下：{"score":"59.4","verdict":"nope"} 以上。';
    expect(parseFeynmanReviewContent(noisy, 'm2')).toEqual({
      score: 59,
      verdict: 'weak',
      strengths: [],
      gaps: [],
      suggestions: [],
      model: 'm2',
    });
    expect(parseFeynmanReviewContent('{"score":150,"verdict":"partial"}', 'm3')?.score).toBe(100);
    expect(parseFeynmanReviewContent('{"score":-3}', 'm4')?.score).toBe(0);
    expect(parseFeynmanReviewContent('{"score":75,"verdict":"weird"}', 'm5')?.verdict).toBe('partial');
    // 数组最多保留 8 条
    const many = '{"score":70,"strengths":["a","b","c","d","e","f","g","h","i","j"]}';
    expect(parseFeynmanReviewContent(many, 'm6')?.strengths).toHaveLength(8);
  });

  it('非 JSON / 缺 score / score 非数字 → null', () => {
    expect(parseFeynmanReviewContent('完全不是 JSON', 'm')).toBeNull();
    expect(parseFeynmanReviewContent('{"verdict":"solid"}', 'm')).toBeNull();
    expect(parseFeynmanReviewContent('{"score":"abc"}', 'm')).toBeNull();
    expect(parseFeynmanReviewContent('[1,2,3]', 'm')).toBeNull();
  });
});

describe('v2 费曼：POST /api/feynman/review', () => {
  it('未登录 → 401；body 非法 → 400 VALIDATION', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, env: ENV_WITH_KEY });
    const unauth = await h.request('/api/feynman/review', { body: VALID_BODY });
    expect(unauth.status).toBe(401);
    const { cookie } = await h.register();
    for (const bad of [{ ...VALID_BODY, text: '' }, { ...VALID_BODY, kpId: undefined }, {}]) {
      const res = await h.request('/api/feynman/review', { cookie, body: bad });
      expect(res.status).toBe(400);
      expect((await h.readJson(res)).error.code).toBe('VALIDATION');
    }
  });

  it('未配置 FEYNMAN_LLM_API_KEY → 502 LLM_UNAVAILABLE，且不发任何上游请求', async () => {
    const llmFetch = vi.fn(async () => chatCompletion('{}'));
    const h = createHarness({
      candidates: SAMPLE_CANDIDATES,
      llmFetch: llmFetch as unknown as typeof fetch,
    });
    const { cookie } = await h.register();
    const res = await h.request('/api/feynman/review', { cookie, body: VALID_BODY });
    expect(res.status).toBe(502);
    expect((await h.readJson(res)).error.code).toBe('LLM_UNAVAILABLE');
    expect(llmFetch).not.toHaveBeenCalled();
  });

  it('成功：转发 /chat/completions（Bearer key、model、messages 含标题/摘要/讲解），解析围栏 JSON → 200', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const llmFetch = (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return chatCompletion('```json\n' + JSON.stringify(REVIEW_FIXTURE) + '\n```');
    }) as unknown as typeof fetch;
    const h = createHarness({
      candidates: SAMPLE_CANDIDATES,
      env: ENV_WITH_KEY,
      llmFetch,
    });
    const { cookie } = await h.register();
    const res = await h.request('/api/feynman/review', { cookie, body: VALID_BODY });
    expect(res.status).toBe(200);
    const body = FeynmanReviewResponseSchema.parse(await h.readJson(res));
    expect(body).toEqual(REVIEW_FIXTURE);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://llm.test/v1/chat/completions');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
    expect(headers['Content-Type']).toBe('application/json');
    const sent = JSON.parse(String(calls[0].init?.body)) as {
      model: string;
      stream: boolean;
      messages: Array<{ role: string; content: string }>;
    };
    expect(sent.model).toBe('mock-model');
    expect(sent.stream).toBe(false);
    expect(sent.messages[0].role).toBe('system');
    expect(sent.messages[1].role).toBe('user');
    expect(sent.messages[1].content).toContain('会计基本假设');
    expect(sent.messages[1].content).toContain('kp.acc.1');
    expect(sent.messages[1].content).toContain(VALID_BODY.text);
    expect(sent.messages[1].content).toContain('会计基本假设包括');
  });

  it('上游 500 → 502 LLM_UNAVAILABLE', async () => {
    const llmFetch = (async () => new Response('upstream boom', { status: 500 })) as unknown as typeof fetch;
    const h = createHarness({ candidates: SAMPLE_CANDIDATES, env: ENV_WITH_KEY, llmFetch });
    const { cookie } = await h.register();
    const res = await h.request('/api/feynman/review', { cookie, body: VALID_BODY });
    expect(res.status).toBe(502);
    expect((await h.readJson(res)).error.code).toBe('LLM_UNAVAILABLE');
  });

  it('上游响应非 JSON / 缺 choices / 模型输出不是合法 JSON → 502', async () => {
    const cases: Array<() => Response> = [
      () => new Response('not json at all', { status: 200 }),
      () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
      () => chatCompletion('模型说：这道题你答得不错，但不够全面。'),
      () => chatCompletion(JSON.stringify({ verdict: 'solid' })),
    ];
    for (const make of cases) {
      const llmFetch = (async () => make()) as unknown as typeof fetch;
      const h = createHarness({ candidates: SAMPLE_CANDIDATES, env: ENV_WITH_KEY, llmFetch });
      const { cookie } = await h.register();
      const res = await h.request('/api/feynman/review', { cookie, body: VALID_BODY });
      expect(res.status).toBe(502);
      expect((await h.readJson(res)).error.code).toBe('LLM_UNAVAILABLE');
    }
  });

  it('网络异常 → 502；超过 llmTimeoutMs 未返回（AbortSignal 触发）→ 502', async () => {
    const throwingFetch = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const h1 = createHarness({ candidates: SAMPLE_CANDIDATES, env: ENV_WITH_KEY, llmFetch: throwingFetch });
    const u1 = await h1.register();
    const r1 = await h1.request('/api/feynman/review', { cookie: u1.cookie, body: VALID_BODY });
    expect(r1.status).toBe(502);
    expect((await h1.readJson(r1)).error.code).toBe('LLM_UNAVAILABLE');

    const hangingFetch = ((_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal as AbortSignal | undefined;
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      })) as unknown as typeof fetch;
    const h2 = createHarness({
      candidates: SAMPLE_CANDIDATES,
      env: ENV_WITH_KEY,
      llmFetch: hangingFetch,
      llmTimeoutMs: 20,
    });
    const u2 = await h2.register();
    const r2 = await h2.request('/api/feynman/review', { cookie: u2.cookie, body: VALID_BODY });
    expect(r2.status).toBe(502);
    expect((await h2.readJson(r2)).error.code).toBe('LLM_UNAVAILABLE');
  });
});

describe('v2 费曼：GET/POST /api/feynman/notes', () => {
  it('未登录 → 401；保存 201 {id} → 列表按 createdAt 倒序、kpId 过滤、limit', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const unauthList = await h.request('/api/feynman/notes');
    expect(unauthList.status).toBe(401);
    const unauthPost = await h.request('/api/feynman/notes', { body: { kpId: 'kp.acc.1', text: 'x' } });
    expect(unauthPost.status).toBe(401);

    const { cookie } = await h.register();

    h.setNow('2026-12-28T04:00:00.000Z');
    const r1 = await h.request('/api/feynman/notes', {
      cookie,
      body: { kpId: 'kp.acc.1', text: '第一遍讲解' },
    });
    expect(r1.status).toBe(201);
    const n1 = FeynmanNoteCreateResponseSchema.parse(await h.readJson(r1));
    expect(Object.keys(n1)).toEqual(['id']);

    h.setNow('2026-12-28T05:00:00.000Z');
    const r2 = await h.request('/api/feynman/notes', {
      cookie,
      body: { kpId: 'kp.acc.1', text: '第二遍讲解', score: 82, review: REVIEW_FIXTURE },
    });
    expect(r2.status).toBe(201);
    const n2 = FeynmanNoteCreateResponseSchema.parse(await h.readJson(r2));

    h.setNow('2026-12-28T06:00:00.000Z');
    const r3 = await h.request('/api/feynman/notes', {
      cookie,
      body: { kpId: 'kp.acc.2', text: '借贷记账法讲解', score: null, review: null },
    });
    expect(r3.status).toBe(201);
    const n3 = FeynmanNoteCreateResponseSchema.parse(await h.readJson(r3));
    expect(new Set([n1.id, n2.id, n3.id]).size).toBe(3);

    const listRes = await h.request('/api/feynman/notes', { cookie });
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('cache-control')).toBe('no-store');
    const list = FeynmanNotesResponseSchema.parse(await h.readJson(listRes));
    expect(list.items.map((i) => i.id)).toEqual([n3.id, n2.id, n1.id]);
    expect(list.items[2]).toEqual({
      id: n1.id,
      kpId: 'kp.acc.1',
      text: '第一遍讲解',
      score: null,
      review: null,
      createdAt: '2026-12-28T04:00:00.000Z',
    });
    expect(list.items[1]).toEqual({
      id: n2.id,
      kpId: 'kp.acc.1',
      text: '第二遍讲解',
      score: 82,
      review: REVIEW_FIXTURE,
      createdAt: '2026-12-28T05:00:00.000Z',
    });
    expect(list.items[0]).toEqual({
      id: n3.id,
      kpId: 'kp.acc.2',
      text: '借贷记账法讲解',
      score: null,
      review: null,
      createdAt: '2026-12-28T06:00:00.000Z',
    });
    for (const item of list.items) FeynmanNoteSchema.parse(item);

    const filtered = FeynmanNotesResponseSchema.parse(
      await h.readJson(await h.request('/api/feynman/notes?kpId=kp.acc.1', { cookie })),
    );
    expect(filtered.items.map((i) => i.id)).toEqual([n2.id, n1.id]);

    const limited = FeynmanNotesResponseSchema.parse(
      await h.readJson(await h.request('/api/feynman/notes?limit=1', { cookie })),
    );
    expect(limited.items.map((i) => i.id)).toEqual([n3.id]);

    for (const qs of ['limit=0', 'limit=101', 'limit=abc']) {
      const bad = await h.request(`/api/feynman/notes?${qs}`, { cookie });
      expect(bad.status).toBe(400);
      expect((await h.readJson(bad)).error.code).toBe('VALIDATION');
    }
  });

  it('body 非法 → 400；用户隔离：B 看不到 A 的笔记', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const a = await h.register('feyn-a@example.com');
    const b = await h.register('feyn-b@example.com');

    const invalidBodies: unknown[] = [
      { kpId: 'kp.acc.1', text: '' },
      { text: '缺 kpId' },
      { kpId: 'kp.acc.1', text: 'x', score: 101 },
      { kpId: 'kp.acc.1', text: 'x', score: 80.5 },
      { kpId: 'kp.acc.1', text: 'x', review: { score: 80 } },
    ];
    for (const body of invalidBodies) {
      const res = await h.request('/api/feynman/notes', { cookie: a.cookie, body });
      expect(res.status).toBe(400);
      expect((await h.readJson(res)).error.code).toBe('VALIDATION');
    }
    expect(h.db.state.feynman_notes).toHaveLength(0);

    const created = await h.request('/api/feynman/notes', {
      cookie: a.cookie,
      body: { kpId: 'kp.acc.1', text: 'A 的笔记' },
    });
    expect(created.status).toBe(201);
    expect(h.db.state.feynman_notes).toHaveLength(1);

    const listB = FeynmanNotesResponseSchema.parse(
      await h.readJson(await h.request('/api/feynman/notes', { cookie: b.cookie })),
    );
    expect(listB.items).toEqual([]);
    const listA = FeynmanNotesResponseSchema.parse(
      await h.readJson(await h.request('/api/feynman/notes', { cookie: a.cookie })),
    );
    expect(listA.items).toHaveLength(1);
    expect(listA.items[0].text).toBe('A 的笔记');
  });

  it('库里 review 为脏数据（非契约结构）时仍 200，review 归一为 null', async () => {
    const h = createHarness({ candidates: SAMPLE_CANDIDATES });
    const { cookie } = await h.register();
    const created = await h.request('/api/feynman/notes', {
      cookie,
      body: { kpId: 'kp.acc.1', text: '笔记' },
    });
    expect(created.status).toBe(201);
    // 直接篡改内存执行器里的行（模拟历史脏数据）。
    const row = h.db.state.feynman_notes[0] as Record<string, unknown>;
    row.review = { score: 'bad' };
    row.score = 'not-a-number';
    const list = FeynmanNotesResponseSchema.parse(
      await h.readJson(await h.request('/api/feynman/notes', { cookie })),
    );
    expect(list.items[0].review).toBeNull();
    expect(list.items[0].score === null || Number.isFinite(list.items[0].score)).toBe(true);
  });
});
