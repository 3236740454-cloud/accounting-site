import { useEffect, useState } from 'react';

/**
 * 订阅 CSS 媒体查询。环境不支持 matchMedia（如 jsdom 部分场景）时返回 defaultValue。
 * 断点与 05 §3 一致：桌面 ≥1024、手机 <768。
 */
export function useMediaQuery(query: string, defaultValue = true): boolean {
  const read = (): boolean => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return defaultValue;
    return window.matchMedia(query).matches;
  };
  const [matches, setMatches] = useState<boolean>(read);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    // 旧版 Safari 兼容
    if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    }
    return undefined;
  }, [query, defaultValue]);

  return matches;
}

export const DESKTOP_QUERY = '(min-width: 1024px)';
export const MOBILE_QUERY = '(max-width: 767px)';
