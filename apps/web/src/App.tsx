import { NavLink, Outlet } from 'react-router-dom';

const NAV: Array<{ to: string; label: string; end?: boolean }> = [
  { to: '/', label: '今日', end: true },
  { to: '/subjects/accounting', label: '学科' },
  { to: '/subjects/comprehensive', label: '综合素质' },
  { to: '/search', label: '搜索' },
  { to: '/login', label: '登录' },
];

/** 脚手架壳：TopBar 最小锚点 + Outlet。正式外壳由 left-nav（T06）实现。 */
export function App() {
  return (
    <div className="app-shell">
      <header className="app-shell__bar">
        <span className="app-shell__logo">accounting-site</span>
        <nav className="app-shell__nav" aria-label="占位导航">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                isActive ? 'app-shell__link is-active' : 'app-shell__link'
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="app-shell__main">
        <Outlet />
      </main>
    </div>
  );
}
