/**
 * 3D 知识球的运行环境探测与性能预算（纯函数，便于单测）。
 * 所有全局对象访问都做 typeof 防御，jsdom / SSR 下安全。
 */

/** WebGL 可用性：检测 canvas.getContext('webgl2' | 'webgl') 是否返回上下文。 */
export function detectWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

/** 低端设备判定：逻辑核心数 ≤ 2 或设备内存 ≤ 2GB（字段缺失时视为非低端）。 */
export function isLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithMemory;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;
  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  if (cores !== null && cores > 0 && cores <= 2) return true;
  if (memory !== null && memory > 0 && memory <= 2) return true;
  return false;
}

/** 手机断点与 05 §3.2 的移动端断点一致：< 768px。 */
export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(max-width: 767px)').matches;
    } catch {
      /* fall through to innerWidth */
    }
  }
  return typeof window.innerWidth === 'number' ? window.innerWidth < 768 : false;
}

/** DPR 上限：桌面 ≤ 1.5，移动 ≤ 1.0。 */
export function getPixelRatioCap(mobile: boolean): number {
  return mobile ? 1.0 : 1.5;
}

/** prefers-reduced-motion: reduce → 停止自转。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** 订阅 reduced-motion 变化；返回取消订阅函数。 */
export function subscribeReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  let query: MediaQueryList;
  try {
    query = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    return () => undefined;
  }
  const handler = (event: MediaQueryListEvent) => onChange(event.matches);
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', handler);
    return () => query.removeEventListener('change', handler);
  }
  // Safari < 14 兜底
  const legacy = query as MediaQueryList & {
    addListener?: (listener: (event: MediaQueryListEvent) => void) => void;
    removeListener?: (listener: (event: MediaQueryListEvent) => void) => void;
  };
  legacy.addListener?.(handler);
  return () => legacy.removeListener?.(handler);
}

/* ---------- 性能预算 ---------- */

/** 目标帧率：桌面 60fps，移动 30fps。 */
export function getTargetFps(mobile: boolean): number {
  return mobile ? 30 : 60;
}

/** 低于目标帧率的 80% 视为掉帧。 */
export const FPS_FLOOR_RATIO = 0.8;

/** 连续 2 个 1 秒窗口掉帧 → 先把 DPR 降到 1.0。 */
export const DPI_DOWNGRADE_WINDOWS = 2;

/** 连续 4 个 1 秒窗口掉帧（或 DPR 已为 1 仍掉帧）→ 自动降级为 2D。 */
export const FPS_DEGRADE_WINDOWS = 4;

/* ---------- 3D 场景常量 ---------- */

/** 标签数量上限（05 §6.1：≤ 30）。 */
export const MAX_LABELS = 30;

/** 球面半径（世界单位）。 */
export const SPHERE_RADIUS = 1.75;

/** 相机默认距离 / 缩放范围。 */
export const CAMERA_DEFAULT_DISTANCE = 4.4;
export const CAMERA_MIN_DISTANCE = 2.6;
export const CAMERA_MAX_DISTANCE = 7;

/** 点击判定：按下到抬起位移 < 8px 且时长 < 600ms 才视为点击（否则是拖拽）。 */
export const CLICK_MOVE_TOLERANCE = 8;
export const CLICK_TIME_TOLERANCE = 600;
