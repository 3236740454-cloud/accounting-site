import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../Button';
import type { DemoState } from '../Button';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Button', () => {
  it('四个 variant 各自标在 data-variant 上，默认 variant 为 secondary', () => {
    const { rerender } = render(<Button>默认</Button>);
    expect(screen.getByRole('button', { name: '默认' })).toHaveAttribute('data-variant', 'secondary');
    for (const v of ['primary', 'secondary', 'ghost', 'danger'] as const) {
      rerender(<Button variant={v}>按钮</Button>);
      expect(screen.getByRole('button', { name: '按钮' })).toHaveAttribute('data-variant', v);
    }
  });

  it('默认 type=button（不意外提交表单），可覆盖为 submit', () => {
    const { rerender } = render(<Button>点</Button>);
    expect(screen.getByRole('button', { name: '点' })).toHaveAttribute('type', 'button');
    rerender(<Button type="submit">提交</Button>);
    expect(screen.getByRole('button', { name: '提交' })).toHaveAttribute('type', 'submit');
  });

  it('点击触发 onClick；disabled 时不触发且 focus 不可达', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <Button onClick={onClick} variant="primary">
        保存
      </Button>,
    );
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        保存
      </Button>,
    );
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('loading：禁用点击、aria-busy=true、保留文案并显示 spinner', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { container } = render(
      <Button loading onClick={onClick} variant="primary">
        登录中…
      </Button>,
    );
    const btn = screen.getByRole('button', { name: '登录中…' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('[class*="spinner"]')).not.toBeNull();
    await user.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('error 态标注 data-state=error', () => {
    render(<Button error>重试</Button>);
    expect(screen.getByRole('button', { name: '重试' })).toHaveAttribute('data-state', 'error');
  });

  it('八种展示态均可通过 demoState 强制（设计系统页）', () => {
    const states: DemoState[] = [
      'default',
      'hover',
      'active',
      'focus-visible',
      'disabled',
      'loading',
      'error',
      'empty',
    ];
    for (const state of states) {
      const { unmount } = render(<Button demoState={state}>态-{state}</Button>);
      const btn = screen.getByRole('button', { name: `态-${state}` });
      expect(btn).toHaveAttribute('data-state', state);
      if (state === 'loading') expect(btn).toHaveAttribute('aria-busy', 'true');
      unmount();
    }
  });

  it('forwardRef 指向真实 button，iconLeft/iconRight 可渲染', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} iconLeft={<span data-testid="left">←</span>} iconRight={<span data-testid="right">→</span>}>
        带图标
      </Button>,
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    expect(screen.getByTestId('left')).toBeInTheDocument();
    expect(screen.getByTestId('right')).toBeInTheDocument();
  });
});
