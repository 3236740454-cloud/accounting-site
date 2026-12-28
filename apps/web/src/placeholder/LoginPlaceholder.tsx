import { Link } from 'react-router-dom';

/** 占位页：登录 / 注册。T06 由 left-nav 接入 auth feature。 */
export function LoginPlaceholder() {
  return (
    <section className="placeholder" aria-labelledby="login-title">
      <h1 id="login-title">登录 / 注册（占位）</h1>
      <p>账号表单与 /login?next= 跳转由 left-nav 在 T06 接入。</p>
      <p>
        <Link to="/">返回今日</Link>
      </p>
    </section>
  );
}
