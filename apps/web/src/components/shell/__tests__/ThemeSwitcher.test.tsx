import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_THEME, THEME_STORAGE_KEY, THEMES, initTheme, useThemeStore } from '../../../stores/theme';
import { ThemeSwitcher } from '../ThemeSwitcher';

beforeEach(() => {
  localStorage.clear();
  useThemeStore.setState({ theme: DEFAULT_THEME });
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.colorScheme = '';
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  useThemeStore.setState({ theme: DEFAULT_THEME });
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.colorScheme = '';
});

describe('ThemeSwitcher（右上角四主题切换）', () => {
  it('默认纸墨账簿；打开菜单四主题齐全、当前项选中、焦点落在当前项', async () => {
    const user = userEvent.setup();
    render(<ThemeSwitcher />);
    const trigger = screen.getByTestId('theme-switcher');
    expect(trigger).toHaveAttribute('aria-label', '切换主题（当前：纸墨账簿）');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByTestId('theme-menu')).getAllByRole('menuitemradio')).toHaveLength(4);
    expect(screen.getByTestId('theme-option-paper')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('theme-option-terminal')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('theme-option-lobby')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('theme-option-swiss')).toHaveAttribute('aria-checked', 'false');
    expect(document.activeElement).toBe(screen.getByTestId('theme-option-paper'));
  });

  it('点选主题：立即切换 data-theme、写入 localStorage、关闭菜单、焦点回按钮', async () => {
    const user = userEvent.setup();
    render(<ThemeSwitcher />);

    await user.click(screen.getByTestId('theme-switcher'));
    await user.click(screen.getByTestId('theme-option-terminal'));
    expect(document.documentElement).toHaveAttribute('data-theme', 'terminal');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('terminal');
    expect(useThemeStore.getState().theme).toBe('terminal');
    expect(screen.queryByTestId('theme-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('theme-switcher')).toHaveAttribute('aria-label', '切换主题（当前：数据终端）');
    expect(document.activeElement).toBe(screen.getByTestId('theme-switcher'));

    await user.click(screen.getByTestId('theme-switcher'));
    await user.click(screen.getByTestId('theme-option-lobby'));
    expect(document.documentElement).toHaveAttribute('data-theme', 'lobby');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('lobby');

    await user.click(screen.getByTestId('theme-switcher'));
    await user.click(screen.getByTestId('theme-option-swiss'));
    expect(document.documentElement).toHaveAttribute('data-theme', 'swiss');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('swiss');

    // 可以随时换回纸墨账簿
    await user.click(screen.getByTestId('theme-switcher'));
    await user.click(screen.getByTestId('theme-option-paper'));
    expect(document.documentElement).toHaveAttribute('data-theme', 'paper');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('paper');
  });

  it('键盘：↑↓/Home/End 移动焦点，Enter 选中，Esc 关闭并回到按钮；点外部关闭', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <ThemeSwitcher />
        <button type="button">outside</button>
      </div>,
    );
    await user.click(screen.getByTestId('theme-switcher'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByTestId('theme-option-terminal'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByTestId('theme-option-swiss'));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(screen.getByTestId('theme-option-paper'));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(screen.getByTestId('theme-option-swiss'));
    await user.keyboard('{Enter}');
    expect(document.documentElement).toHaveAttribute('data-theme', 'swiss');
    expect(screen.queryByTestId('theme-menu')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('theme-switcher'));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('theme-menu')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('theme-switcher'));

    await user.click(screen.getByTestId('theme-switcher'));
    expect(screen.getByTestId('theme-menu')).toBeInTheDocument();
    await user.click(screen.getByText('outside'));
    expect(screen.queryByTestId('theme-menu')).not.toBeInTheDocument();
  });
});

describe('theme store / initTheme', () => {
  it('initTheme 读取已存主题并写到 <html data-theme>；非法值回退纸墨账簿', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'lobby');
    expect(initTheme()).toBe('lobby');
    expect(document.documentElement).toHaveAttribute('data-theme', 'lobby');

    localStorage.setItem(THEME_STORAGE_KEY, 'neon');
    expect(initTheme()).toBe('paper');
    expect(document.documentElement).toHaveAttribute('data-theme', 'paper');

    localStorage.removeItem(THEME_STORAGE_KEY);
    expect(initTheme()).toBe(DEFAULT_THEME);
  });

  it('四套主题元数据齐全（id / 中文名 / 深色标记）', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['paper', 'terminal', 'lobby', 'swiss']);
    expect(THEMES.map((t) => t.name)).toEqual(['纸墨账簿', '数据终端', '游戏大厅', '极简瑞士']);
    expect(THEMES.filter((t) => t.dark).map((t) => t.id)).toEqual(['terminal']);
  });

  it('useThemeStore.setTheme 忽略非法 id', () => {
    useThemeStore.getState().setTheme('terminal');
    // @ts-expect-error 故意传非法值验证守卫
    useThemeStore.getState().setTheme('neon');
    expect(useThemeStore.getState().theme).toBe('terminal');
    expect(document.documentElement).toHaveAttribute('data-theme', 'terminal');
  });
});
