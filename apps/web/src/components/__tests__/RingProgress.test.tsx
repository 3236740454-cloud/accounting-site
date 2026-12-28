import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RingProgress } from '../RingProgress';

afterEach(cleanup);

describe('RingProgress', () => {
  it('以 role=progressbar 暴露 0..100 的数值与文字', () => {
    render(<RingProgress value={0.42} label="63/150" />);
    const ring = screen.getByRole('progressbar');
    expect(ring).toHaveAttribute('aria-valuemin', '0');
    expect(ring).toHaveAttribute('aria-valuemax', '100');
    expect(ring).toHaveAttribute('aria-valuenow', '42');
    expect(ring).toHaveAttribute('aria-valuetext', '63/150（42%）');
    expect(ring).toHaveAttribute('aria-label', '进度 63/150');
    expect(ring).toHaveTextContent('63/150');
  });

  it('缺省 label 时显示百分比并给出默认无障碍名', () => {
    render(<RingProgress value={0.5} />);
    const ring = screen.getByRole('progressbar');
    expect(ring).toHaveTextContent('50%');
    expect(ring).toHaveAttribute('aria-label', '进度');
    expect(ring).toHaveAttribute('aria-valuetext', '已完成 50%');
  });

  it('超界与非法值被夹紧到 0..1', () => {
    const { rerender } = render(<RingProgress value={1.7} label="150/150" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    rerender(<RingProgress value={-0.3} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    rerender(<RingProgress value={Number.NaN} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });

  it('svg 对辅助技术隐藏，尺寸按 size prop 生效', () => {
    const { container } = render(<RingProgress value={0.2} size={64} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '64');
    expect(screen.getByTestId('ring-progress')).toHaveStyle({ width: '64px', height: '64px' });
  });

  it('tone 变体可选 success/warn', () => {
    const { rerender } = render(<RingProgress value={0.9} tone="success" />);
    expect(screen.getByTestId('ring-progress').className).toMatch(/success/);
    rerender(<RingProgress value={0.1} tone="warn" />);
    expect(screen.getByTestId('ring-progress').className).toMatch(/warn/);
  });
});
