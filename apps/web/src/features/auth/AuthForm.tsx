import { useId, useRef, useState, type FormEvent } from 'react';
import type { LoginRequest, RegisterRequest } from '@accounting/contracts';
import { Button } from '../../components/Button';
import { describeApiError } from './errorText';
import styles from './auth.module.css';

export type AuthMode = 'login' | 'register';

export interface AuthFormValues {
  email: string;
  password: string;
  displayName?: string;
}

export interface AuthFormProps {
  mode: AuthMode;
  /** 提交成功由外部导航；失败请 throw，表单会映射为中文错误文案。 */
  onSubmit: (values: AuthFormValues) => Promise<void>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;
const NAME_MAX = 40;

interface FieldErrors {
  email?: string;
  password?: string;
  displayName?: string;
}

function validate(mode: AuthMode, values: AuthFormValues): FieldErrors {
  const errors: FieldErrors = {};
  const email = values.email.trim();
  if (!email) errors.email = '请输入邮箱';
  else if (!EMAIL_RE.test(email)) errors.email = '邮箱格式不正确，例如 name@example.com';
  if (mode === 'login') {
    if (!values.password) errors.password = '请输入密码';
  } else {
    if (!values.password) errors.password = '请输入密码';
    else if (values.password.length < PASSWORD_MIN) errors.password = `密码至少 ${PASSWORD_MIN} 位`;
    const name = (values.displayName ?? '').trim();
    if (!name) errors.displayName = '请输入昵称';
    else if (name.length > NAME_MAX) errors.displayName = `昵称最多 ${NAME_MAX} 个字符`;
  }
  return errors;
}

/**
 * 登录/注册共用表单：前端校验 + 服务端错误中文映射 + loading/disabled 态。
 * 字段用 aria-invalid / aria-describedby 关联错误文案，错误容器 role="alert"。
 */
export function AuthForm({ mode, onSubmit }: AuthFormProps) {
  const baseId = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const isRegister = mode === 'register';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;
    const values: AuthFormValues = { email: email.trim(), password, displayName: isRegister ? displayName.trim() : undefined };
    const nextErrors = validate(mode, values);
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (err) {
      setServerError(describeApiError(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label={isRegister ? '注册表单' : '登录表单'} data-testid="auth-form">
      {serverError ? (
        <p className={styles.serverError} role="alert" data-testid="auth-error">
          {serverError}
        </p>
      ) : null}

      {isRegister ? (
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${baseId}-name`}>
            昵称
          </label>
          <input
            id={`${baseId}-name`}
            className={styles.input}
            type="text"
            name="displayName"
            autoComplete="nickname"
            value={displayName}
            maxLength={NAME_MAX}
            placeholder="怎么称呼你"
            disabled={submitting}
            aria-invalid={errors.displayName ? 'true' : undefined}
            aria-describedby={errors.displayName ? `${baseId}-name-err` : undefined}
            data-testid="auth-displayName"
            onChange={(e) => setDisplayName(e.target.value)}
          />
          {errors.displayName ? (
            <p id={`${baseId}-name-err`} className={styles.fieldError} role="alert">
              {errors.displayName}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${baseId}-email`}>
          邮箱
        </label>
        <input
          id={`${baseId}-email`}
          className={styles.input}
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          placeholder="name@example.com"
          disabled={submitting}
          aria-invalid={errors.email ? 'true' : undefined}
          aria-describedby={errors.email ? `${baseId}-email-err` : undefined}
          data-testid="auth-email"
          onChange={(e) => setEmail(e.target.value)}
        />
        {errors.email ? (
          <p id={`${baseId}-email-err`} className={styles.fieldError} role="alert">
            {errors.email}
          </p>
        ) : null}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${baseId}-password`}>
          密码
        </label>
        <input
          id={`${baseId}-password`}
          className={styles.input}
          type="password"
          name="password"
          autoComplete={isRegister ? 'new-password' : 'current-password'}
          value={password}
          placeholder={isRegister ? `至少 ${PASSWORD_MIN} 位` : '请输入密码'}
          disabled={submitting}
          aria-invalid={errors.password ? 'true' : undefined}
          aria-describedby={errors.password ? `${baseId}-password-err` : `${baseId}-password-hint`}
          data-testid="auth-password"
          onChange={(e) => setPassword(e.target.value)}
        />
        {errors.password ? (
          <p id={`${baseId}-password-err`} className={styles.fieldError} role="alert">
            {errors.password}
          </p>
        ) : isRegister ? (
          <p id={`${baseId}-password-hint`} className={styles.hint}>
            密码至少 {PASSWORD_MIN} 位
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        loading={submitting}
        disabled={submitting}
        data-testid="auth-submit"
      >
        {submitting ? (isRegister ? '注册中…' : '登录中…') : isRegister ? '注册并登录' : '登录'}
      </Button>
    </form>
  );
}

/** 把表单值收窄成契约请求体（注册模式必带 displayName）。 */
export function toLoginRequest(values: AuthFormValues): LoginRequest {
  return { email: values.email.trim(), password: values.password };
}
export function toRegisterRequest(values: AuthFormValues): RegisterRequest {
  return { email: values.email.trim(), password: values.password, displayName: (values.displayName ?? '').trim() };
}
