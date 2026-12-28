import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useSessionStore } from '../../stores/session';
import { AuthForm, toRegisterRequest } from './AuthForm';
import { safeNext } from './errorText';
import styles from './auth.module.css';

/** /register：注册成功后自动登录（session.register 内部完成）→ 跳 next 或 /。 */
export function RegisterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useSessionStore((s) => s.status);
  const register = useSessionStore((s) => s.register);
  const next = safeNext(params.get('next'), '/');

  if (status === 'authenticated') {
    return <Navigate to={next} replace />;
  }

  const loginHref = next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';

  return (
    <main className={styles.page} data-testid="register-page">
      <div className={styles.card}>
        <h1 className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            会
          </span>
          创建账号
        </h1>
        <p className={styles.subtitle}>注册成功后会自动登录。</p>
        <AuthForm
          mode="register"
          onSubmit={async (values) => {
            await register(toRegisterRequest(values));
            navigate(next, { replace: true });
          }}
        />
        <p className={styles.alt}>
          已有账号？
          <Link className={styles.altLink} to={loginHref}>
            去登录
          </Link>
        </p>
      </div>
    </main>
  );
}

export default RegisterPage;
