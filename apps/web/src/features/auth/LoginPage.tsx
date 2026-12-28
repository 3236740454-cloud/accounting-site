import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useSessionStore } from '../../stores/session';
import { AuthForm, toLoginRequest } from './AuthForm';
import { safeNext } from './errorText';
import styles from './auth.module.css';

/** /login：登录成功 → 跳 next（站内路径）或 /；已登录直接重定向。 */
export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useSessionStore((s) => s.status);
  const login = useSessionStore((s) => s.login);
  const next = safeNext(params.get('next'), '/');

  if (status === 'authenticated') {
    return <Navigate to={next} replace />;
  }

  const registerHref = next !== '/' ? `/register?next=${encodeURIComponent(next)}` : '/register';

  return (
    <main className={styles.page} data-testid="login-page">
      <div className={styles.card}>
        <h1 className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            会
          </span>
          CPA 刷题
        </h1>
        <p className={styles.subtitle}>登录后同步你的学习进度与题库。</p>
        <AuthForm
          mode="login"
          onSubmit={async (values) => {
            await login(toLoginRequest(values));
            navigate(next, { replace: true });
          }}
        />
        <p className={styles.alt}>
          还没有账号？
          <Link className={styles.altLink} to={registerHref}>
            去注册
          </Link>
        </p>
      </div>
    </main>
  );
}

export default LoginPage;
