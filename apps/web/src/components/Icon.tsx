import type { CSSProperties } from 'react';

export type IconName =
  | 'logo'
  | 'search'
  | 'menu'
  | 'close'
  | 'chevron-down'
  | 'chevron-right'
  | 'settings'
  | 'logout'
  | 'user'
  | 'book'
  | 'grid'
  | 'target'
  | 'alert'
  | 'info'
  | 'refresh'
  | 'plus'
  | 'check'
  | 'clock'
  | 'sidebar'
  | 'panel'
  | 'palette'
  | 'spark'
  | 'chart'
  | 'mic'
  | 'library';

const PATHS: Record<IconName, string> = {
  logo: 'M4 5.5c2.8-.9 5.4-.6 8 1 2.6-1.6 5.2-1.9 8-1v12c-2.8-.9-5.4-.6-8 1-2.6-1.6-5.2-1.9-8-1zM12 6.5v12',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
  logout: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c.8-3.6 4-6 8-6s7.2 2.4 8 6',
  book: 'M5 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H5zM19 4h-2a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h3z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.2a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  sidebar: 'M4 5h16v14H4zM9 5v14',
  panel: 'M4 5h16v14H4zM15 5v14',
  palette:
    'M12 3a9 9 0 1 0 0 18h1.4a2 2 0 0 0 0-4H13a2 2 0 0 1 2-2h3.8a2 2 0 0 0 2-2A9 9 0 0 0 12 3zM7.6 11.6h.01M9.8 7.6h.01M14.6 7.6h.01M18 11.2h.01',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z',
  chart: 'M4 20v-6M9 20V8M14 20v-9M19 20V5M2 20h20',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8',
  library: 'M4 5h4v14H4zM10 5h4v14h-4zM17 6l3.5 1-3 12.5-3.5-.9z',
};

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** 有可读标签时才传 title；默认装饰性图标 aria-hidden。 */
  title?: string;
}

export function Icon({ name, size = 20, className, style, title }: IconProps) {
  const labeled = typeof title === 'string' && title.length > 0;
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={labeled ? undefined : true}
      role={labeled ? 'img' : undefined}
      aria-label={labeled ? title : undefined}
      focusable="false"
    >
      {labeled ? <title>{title}</title> : null}
      <path d={PATHS[name]} />
    </svg>
  );
}
