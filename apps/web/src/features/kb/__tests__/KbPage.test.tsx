import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KbDoc, KbIndex } from '@accounting/contracts';
import type { KbLoadResult } from '../../../lib/content';

const { contentMock } = vi.hoisted(() => ({
  contentMock: { loadKbIndex: vi.fn(), loadKbDoc: vi.fn() },
}));

vi.mock('../../../lib/content', () => ({
  loadKbIndex: (...args: unknown[]) => contentMock.loadKbIndex(...args),
  loadKbDoc: (...args: unknown[]) => contentMock.loadKbDoc(...args),
}));

import { KbPage } from '../KbPage';

const INDEX: KbIndex = {
  version: '1.2.0',
  generatedAt: '2026-12-20T00:00:00.000Z',
  sources: [
    {
      id: 'src-cas',
      title: '企业会计准则 2025',
      publisher: '财政部',
      kind: 'standard',
      tier: 1,
      url: 'https://example.com/cas',
      accessedAt: '2026-12-01T00:00:00.000Z',
      licenseNote: '公开文件',
      docId: 'cas',
    },
    {
      id: 'src-law',
      title: '中华人民共和国会计法',
      publisher: '全国人大',
      kind: 'law',
      tier: 1,
      url: 'https://example.com/law',
      accessedAt: '2026-12-02T00:00:00.000Z',
      licenseNote: '法律文本',
      docId: 'law',
    },
    {
      id: 'src-book',
      title: '财务成本管理教材',
      publisher: '财政部',
      kind: 'textbook',
      tier: 2,
      publishedAt: '2025-03-01',
      edition: '2025 年版',
      url: 'https://example.com/book',
      accessedAt: '2026-12-03T00:00:00.000Z',
      licenseNote: '摘录',
      docId: 'book',
    },
  ],
  docs: [
    {
      docId: 'cas',
      sourceId: 'src-cas',
      title: '企业会计准则——基本准则',
      url: 'https://example.com/cas/1',
      bytes: 20480,
      sha256: 'a'.repeat(64),
    },
    {
      docId: 'law',
      sourceId: 'src-law',
      title: '中华人民共和国会计法（全文）',
      url: 'https://example.com/law/1',
      bytes: 1024,
      sha256: 'b'.repeat(64),
    },
    {
      docId: 'book',
      sourceId: 'src-book',
      title: '第二章 财务报表分析',
      url: 'https://example.com/book/2',
      bytes: 512,
      sha256: 'c'.repeat(64),
    },
  ],
  changelog: [
    { version: '1.2.0', date: '2026-12-20', summary: '新增会计法原文。' },
    { version: '1.0.0', date: '2026-11-01', summary: '知识库首版。' },
  ],
};

const DOC_CAS: KbDoc = {
  docId: 'cas',
  sourceId: 'src-cas',
  title: '企业会计准则——基本准则',
  url: 'https://example.com/cas/1',
  fetchedAt: '2026-12-10T08:00:00.000Z',
  contentType: 'text/plain',
  sha256: 'a'.repeat(64),
  text: '第一章 总则\n为了规范企业会计确认、计量和报告行为。',
  sections: [
    { anchor: 'ch1', heading: '第一章 总则', text: '为了规范企业会计确认、计量和报告行为，制定本准则。' },
    { anchor: 'ch2', heading: '第二章 会计信息质量要求', text: '可靠性、相关性、可理解性、可比性。' },
  ],
};

function ok<T>(data: T): KbLoadResult<T> {
  return { data, source: 'network', isStale: false, error: null, revision: 'r1' };
}

function fail<T>(error: string): KbLoadResult<T> {
  return { data: null, source: null, isStale: false, error, revision: null };
}

function renderKb() {
  return render(
    <MemoryRouter initialEntries={['/kb']}>
      <KbPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  contentMock.loadKbIndex.mockReset();
  contentMock.loadKbDoc.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('KbPage：版本号 / changelog / 来源 / 文档列表', () => {
  it('渲染版本号、changelog、来源列表与文档列表', async () => {
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    renderKb();

    expect(await screen.findByTestId('kb-version')).toHaveTextContent('版本 v1.2.0');

    const log = screen.getByTestId('kb-changelog');
    expect(within(log).getByTestId('kb-changelog-1.2.0')).toHaveTextContent('新增会计法原文。');
    expect(within(log).getByTestId('kb-changelog-1.2.0')).toHaveTextContent('2026-12-20');
    expect(within(log).getByTestId('kb-changelog-1.0.0')).toHaveTextContent('知识库首版。');

    const src = screen.getByTestId('kb-source-src-cas');
    expect(src).toHaveTextContent('企业会计准则 2025');
    expect(src).toHaveTextContent('财政部');
    expect(src).toHaveTextContent('准则');
    expect(src).toHaveTextContent('一级来源');
    expect(src).toHaveTextContent('公开文件');
    expect(screen.getByTestId('kb-source-src-book')).toHaveTextContent('2025 年版');

    expect(screen.getByTestId('kb-doc-cas')).toHaveTextContent('企业会计准则——基本准则');
    expect(screen.getByTestId('kb-doc-cas')).toHaveTextContent('20.0 KB');
    expect(screen.getByTestId('kb-doc-law')).toBeInTheDocument();
    expect(screen.getByTestId('kb-doc-book')).toBeInTheDocument();
  });

  it('按出版社筛选文档列表', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    renderKb();
    await screen.findByTestId('kb-doc-list');

    await user.click(screen.getByRole('button', { name: '出版社：财政部' }));
    expect(screen.getByTestId('kb-doc-cas')).toBeInTheDocument();
    expect(screen.getByTestId('kb-doc-book')).toBeInTheDocument();
    expect(screen.queryByTestId('kb-doc-law')).toBeNull();

    await user.click(screen.getByRole('button', { name: '出版社：全国人大' }));
    expect(screen.getByTestId('kb-doc-law')).toBeInTheDocument();
    expect(screen.queryByTestId('kb-doc-cas')).toBeNull();

    await user.click(screen.getByRole('button', { name: '出版社：全部' }));
    expect(screen.getByTestId('kb-doc-cas')).toBeInTheDocument();
    expect(screen.getByTestId('kb-doc-law')).toBeInTheDocument();
  });

  it('按类型筛选文档列表；筛选后为空显示空态', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    renderKb();
    await screen.findByTestId('kb-doc-list');

    await user.click(screen.getByRole('button', { name: '类型：法规' }));
    expect(screen.getByTestId('kb-doc-law')).toBeInTheDocument();
    expect(screen.queryByTestId('kb-doc-cas')).toBeNull();

    // 出版社=财政部 + 类型=法规 → 无匹配文档
    await user.click(screen.getByRole('button', { name: '出版社：财政部' }));
    expect(await screen.findByTestId('kb-empty-docs')).toHaveTextContent('没有符合条件的文档');
    expect(screen.queryByTestId('kb-doc-list')).toBeNull();
  });

  it('空知识库显示 EmptyState，版本号仍可见', async () => {
    contentMock.loadKbIndex.mockResolvedValue(
      ok({ version: '0.0.1', generatedAt: '2026-12-01T00:00:00.000Z', sources: [], docs: [], changelog: [] }),
    );
    renderKb();
    expect(await screen.findByTestId('kb-empty')).toHaveTextContent('知识库暂无内容');
    expect(screen.getByTestId('kb-version')).toHaveTextContent('版本 v0.0.1');
  });

  it('索引加载失败（无数据）显示 ErrorState，可重试', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValueOnce(fail('内容仓库不可达'));
    renderKb();
    const err = await screen.findByTestId('kb-error');
    expect(err).toHaveTextContent('知识库加载失败');
    expect(err).toHaveTextContent('内容仓库不可达');

    contentMock.loadKbIndex.mockResolvedValueOnce(ok(INDEX));
    await user.click(within(err).getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('kb-version')).toHaveTextContent('版本 v1.2.0');
    expect(contentMock.loadKbIndex).toHaveBeenCalledTimes(2);
  });

  it('缓存回退（isStale）显示提示条但仍渲染内容', async () => {
    contentMock.loadKbIndex.mockResolvedValue({
      data: INDEX,
      source: 'cache-fallback',
      isStale: true,
      error: '内容仓库不可达，已回退本地缓存',
      revision: 'r0',
    });
    renderKb();
    expect(await screen.findByTestId('kb-stale-notice')).toHaveTextContent('已回退本地缓存');
    expect(screen.getByTestId('kb-version')).toHaveTextContent('版本 v1.2.0');
  });
});

describe('KbPage：原文阅读', () => {
  it('点文档 → 调 loadKbDoc 并渲染 sections、来源信息、原文 URL 与抓取时间', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    contentMock.loadKbDoc.mockResolvedValue(ok(DOC_CAS));
    renderKb();

    await user.click(await screen.findByTestId('kb-doc-cas'));

    const reader = await screen.findByTestId('kb-reader');
    await waitFor(() => expect(contentMock.loadKbDoc).toHaveBeenCalledWith('cas'));
    expect(await screen.findByTestId('kb-reader-title')).toHaveTextContent('企业会计准则——基本准则');

    const source = screen.getByTestId('kb-reader-source');
    expect(source).toHaveTextContent('准则');
    expect(source).toHaveTextContent('企业会计准则 2025');
    expect(source).toHaveTextContent('财政部');
    expect(source).toHaveTextContent('一级来源');

    const url = screen.getByTestId('kb-reader-url');
    expect(url).toHaveTextContent('https://example.com/cas/1');
    expect(url).toHaveAttribute('href', 'https://example.com/cas/1');
    expect(screen.getByTestId('kb-reader-fetched')).toHaveTextContent('2026-12-10');

    expect(screen.getByTestId('kb-section-ch1')).toHaveTextContent('第一章 总则');
    expect(screen.getByTestId('kb-section-ch1')).toHaveTextContent('为了规范企业会计确认、计量和报告行为，制定本准则。');
    expect(screen.getByTestId('kb-section-ch2')).toHaveTextContent('第二章 会计信息质量要求');
    expect(screen.getByTestId('kb-section-ch2')).toHaveTextContent('可靠性、相关性、可理解性、可比性。');
    expect(within(reader).getByRole('link', { name: '第一章 总则' })).toHaveAttribute('href', '#kb-sec-ch1');

    // 返回列表
    await user.click(screen.getByTestId('kb-reader-back'));
    expect(screen.getByTestId('kb-doc-list')).toBeInTheDocument();
    expect(screen.queryByTestId('kb-reader')).toBeNull();
  });

  it('文档没有 sections 时回退渲染 doc.text', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    contentMock.loadKbDoc.mockResolvedValue(
      ok({ ...DOC_CAS, sections: [], text: '整篇原文纯文本内容' }),
    );
    renderKb();
    await user.click(await screen.findByTestId('kb-doc-cas'));
    expect(await screen.findByTestId('kb-doc-text')).toHaveTextContent('整篇原文纯文本内容');
    expect(screen.queryByTestId('kb-doc-sections')).toBeNull();
  });

  it('文档加载失败显示错误态，可重试', async () => {
    const user = userEvent.setup();
    contentMock.loadKbIndex.mockResolvedValue(ok(INDEX));
    contentMock.loadKbDoc.mockResolvedValueOnce(fail('文档加载失败：HTTP 404'));
    renderKb();
    await user.click(await screen.findByTestId('kb-doc-cas'));

    const err = await screen.findByTestId('kb-reader-error');
    expect(err).toHaveTextContent('文档加载失败');
    expect(err).toHaveTextContent('文档加载失败：HTTP 404');

    contentMock.loadKbDoc.mockResolvedValueOnce(ok(DOC_CAS));
    await user.click(within(err).getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('kb-reader-title')).toHaveTextContent('企业会计准则——基本准则');
    expect(contentMock.loadKbDoc).toHaveBeenCalledTimes(2);
  });
});
