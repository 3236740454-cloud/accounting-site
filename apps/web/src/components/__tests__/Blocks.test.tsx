import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContentBlock } from '@accounting/contracts';
import { BlocksRenderer } from '../Blocks';

afterEach(cleanup);

const FIVE_BLOCKS: ContentBlock[] = [
  { kind: 'text', text: '资产是指企业过去的交易或者事项形成的、预期会给企业带来经济利益的资源。' },
  { kind: 'formula', latex: '资产 = 负债 + 所有者权益', text: '会计恒等式' },
  { kind: 'table', headers: ['要素', '定义'], rows: [['资产', '过去的交易或事项形成'], ['负债', '现时义务']] },
  { kind: 'callout', tone: 'trap', text: '注意区分“现时义务”与“潜在义务”。' },
  { kind: 'case', title: '【例 1-1】', text: '甲公司购入一批原材料……', anchor: '教材 P12' },
];

describe('BlocksRenderer 五类块', () => {
  it('text 渲染为段落', () => {
    const { container } = render(<BlocksRenderer blocks={[FIVE_BLOCKS[0]]} />);
    const block = container.querySelector('[data-block="text"]');
    expect(block).not.toBeNull();
    expect(block).toHaveTextContent('资产是指企业过去的交易');
  });

  it('formula 降级为纯文本：显示 LaTeX 源码与文字说明', () => {
    const { container } = render(<BlocksRenderer blocks={[FIVE_BLOCKS[1]]} />);
    expect(container.querySelector('[data-block="formula"]')).not.toBeNull();
    expect(screen.getByTestId('formula-latex')).toHaveTextContent('资产 = 负债 + 所有者权益');
    expect(screen.getByTestId('formula-text')).toHaveTextContent('会计恒等式');
    // 无 KaTeX 等渲染依赖：仅纯文本
    expect(container.querySelector('math, .katex')).toBeNull();
  });

  it('formula 无 text 时仅显示源码', () => {
    render(<BlocksRenderer blocks={[{ kind: 'formula', latex: 'a^2 + b^2 = c^2' }]} />);
    expect(screen.getByTestId('formula-latex')).toHaveTextContent('a^2 + b^2 = c^2');
    expect(screen.queryByTestId('formula-text')).toBeNull();
  });

  it('table 渲染表头/表体并带可横向滚动区域', () => {
    render(<BlocksRenderer blocks={[FIVE_BLOCKS[2]]} />);
    const region = screen.getByRole('region', { name: '表格（可横向滚动）' });
    expect(region).toHaveAttribute('tabindex', '0');
    const table = within(region).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['要素', '定义']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('负债')).toBeInTheDocument();
    expect(within(table).getByText('现时义务')).toBeInTheDocument();
  });

  it('callout 按 tone 渲染标签与提示语义', () => {
    const { container, rerender } = render(<BlocksRenderer blocks={[FIVE_BLOCKS[3]]} />);
    const callout = container.querySelector('[data-block="callout"]');
    expect(callout).toHaveAttribute('data-tone', 'trap');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('易错');
    expect(note).toHaveTextContent('注意区分“现时义务”与“潜在义务”');

    rerender(<BlocksRenderer blocks={[{ kind: 'callout', tone: 'warn', text: '易混淆点' }]} />);
    expect(screen.getByRole('note')).toHaveTextContent('注意');
    rerender(<BlocksRenderer blocks={[{ kind: 'callout', tone: 'tip', text: '记忆口诀' }]} />);
    expect(screen.getByRole('note')).toHaveTextContent('提示');
  });

  it('case 渲染标题、正文与出处锚点', () => {
    render(<BlocksRenderer blocks={[FIVE_BLOCKS[4]]} />);
    const section = screen.getByRole('region', { name: '【例 1-1】' });
    expect(section).toHaveTextContent('甲公司购入一批原材料');
    expect(section).toHaveTextContent('教材 P12');
  });

  it('混合五类块按顺序全部渲染', () => {
    const { container } = render(<BlocksRenderer blocks={FIVE_BLOCKS} />);
    const rendered = Array.from(container.querySelectorAll('[data-block]')).map((el) => el.getAttribute('data-block'));
    expect(rendered).toEqual(['text', 'formula', 'table', 'callout', 'case']);
  });

  it('空 blocks 或 undefined 显示空态文案', () => {
    const { rerender } = render(<BlocksRenderer blocks={[]} />);
    expect(screen.getByTestId('blocks')).toHaveTextContent('暂无正文内容');
    expect(screen.getByTestId('blocks')).toHaveAttribute('data-empty', 'true');
    rerender(<BlocksRenderer blocks={undefined} emptyText="未收录正文" />);
    expect(screen.getByTestId('blocks')).toHaveTextContent('未收录正文');
  });
});
