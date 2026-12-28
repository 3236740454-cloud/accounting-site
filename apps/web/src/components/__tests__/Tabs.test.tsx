import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Tabs } from '../Tabs';
import type { TabItem } from '../Tabs';

afterEach(cleanup);

const ITEMS: TabItem[] = [
  { id: 'a', label: '第一章' },
  { id: 'b', label: '第二章' },
  { id: 'c', label: '第三章', disabled: true },
  { id: 'd', label: '第四章' },
];

function Harness({ initial = 'a', onChange }: { initial?: string; onChange?: (id: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <Tabs
      items={ITEMS}
      value={value}
      ariaLabel="章节标签"
      data-testid="tabs"
      onChange={(id) => {
        setValue(id);
        onChange?.(id);
      }}
    />
  );
}

describe('Tabs', () => {
  it('渲染 tablist/tab 语义与 aria-selected、roving tabindex', () => {
    render(<Harness />);
    const tablist = screen.getByRole('tablist', { name: '章节标签' });
    expect(tablist).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByRole('tab', { name: '第一章' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '第一章' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: '第二章' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: '第二章' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: '第三章' })).toBeDisabled();
  });

  it('← → 切换并聚焦，跳过禁用项', async () => {
    const user = userEvent.setup();
    const changes: string[] = [];
    render(<Harness onChange={(id) => changes.push(id)} />);
    const first = screen.getByRole('tab', { name: '第一章' });
    first.focus();

    await user.keyboard('{ArrowRight}');
    expect(changes).toEqual(['b']);
    expect(screen.getByRole('tab', { name: '第二章' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: '第二章' })).toHaveAttribute('aria-selected', 'true');

    // 第二章 → 右：跳过禁用的第三章，落到第四章
    await user.keyboard('{ArrowRight}');
    expect(changes).toEqual(['b', 'd']);
    expect(screen.getByRole('tab', { name: '第四章' })).toHaveFocus();

    // 回到最左后再左：循环到第一个可用项（回绕）
    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: '第一章' })).toHaveFocus();
  });

  it('Home / End 跳转到可用项首尾', async () => {
    const user = userEvent.setup();
    const changes: string[] = [];
    render(<Harness initial="b" onChange={(id) => changes.push(id)} />);
    screen.getByRole('tab', { name: '第二章' }).focus();
    await user.keyboard('{End}');
    expect(changes.at(-1)).toBe('d');
    expect(screen.getByRole('tab', { name: '第四章' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(changes.at(-1)).toBe('a');
    expect(screen.getByRole('tab', { name: '第一章' })).toHaveFocus();
  });

  it('点击可用 tab 触发 onChange，禁用 tab 不触发', async () => {
    const user = userEvent.setup();
    const changes: string[] = [];
    render(<Harness onChange={(id) => changes.push(id)} />);
    await user.click(screen.getByRole('tab', { name: '第二章' }));
    expect(changes).toEqual(['b']);
    await user.click(screen.getByRole('tab', { name: '第三章' }));
    expect(changes).toEqual(['b']);
  });
});
