import { useEffect, useRef, useState, type RefObject } from 'react';

/** 图表视图框宽度范围：窄屏（手机）按容器实际宽度布局，避免文字被整体缩小到看不清。 */
export const CHART_MIN_WIDTH = 280;
export const CHART_MAX_WIDTH = 640;

/**
 * 量出图表容器的实际宽度，作为 SVG viewBox 宽度（clamp 到 280..640）。
 * - 浏览器：ResizeObserver 监听容器宽度，窗口缩放/侧栏开合时重算；
 * - jsdom / SSR：clientWidth 为 0 或没有 ResizeObserver，保持 fallback（640），布局完全确定。
 */
export function useChartWidth<T extends HTMLElement>(
  fallback: number = CHART_MAX_WIDTH,
  min: number = CHART_MIN_WIDTH,
  max: number = CHART_MAX_WIDTH,
): readonly [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState<number>(() => Math.max(min, Math.min(max, fallback)));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const raw = el.clientWidth;
      if (typeof raw !== 'number' || raw <= 0) return;
      const next = Math.max(min, Math.min(max, Math.round(raw)));
      setWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [min, max]);

  return [ref, width] as const;
}
