import { Link, useLocation } from 'react-router-dom';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import styles from './Shell.module.css';

interface TabDef {
  key: string;
  to: string;
  label: string;
  icon: IconName;
  isActive: (pathname: string) => boolean;
}

const TABS: TabDef[] = [
  { key: 'today', to: '/', label: '今日', icon: 'target', isActive: (p) => p === '/' },
  {
    key: 'subjects',
    to: '/subjects',
    label: '学科',
    icon: 'grid',
    isActive: (p) => p === '/subjects' || p.startsWith('/subjects/') && p !== '/subjects/comprehensive',
  },
  {
    key: 'insights',
    to: '/insights',
    label: '复盘',
    icon: 'chart',
    isActive: (p) => p === '/insights' || p.startsWith('/insights/'),
  },
  {
    key: 'comprehensive',
    to: '/subjects/comprehensive',
    label: '综合素质',
    icon: 'spark',
    isActive: (p) => p === '/subjects/comprehensive',
  },
  { key: 'search', to: '/search', label: '搜索', icon: 'search', isActive: (p) => p === '/search' },
];

/** 手机底部 5 tab（<768 显示）：今日 / 学科 / 复盘 / 综合素质 / 搜索（08 §5.1）。 */
export function MobileTabBar() {
  const location = useLocation();
  return (
    <nav className={styles.tabbar} aria-label="底部主导航" data-testid="mobile-tabbar">
      {TABS.map((tab) => {
        const active = tab.isActive(location.pathname);
        return (
          <Link
            key={tab.key}
            to={tab.to}
            className={styles.tabItem}
            aria-current={active ? 'page' : undefined}
            data-testid={`tabbar-${tab.key}`}
          >
            <Icon name={tab.icon} size={22} />
            <span className={styles.tabLabel}>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
