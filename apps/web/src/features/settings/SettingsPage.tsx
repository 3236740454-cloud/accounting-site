import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SettingsDTO, SettingsPatch } from '@accounting/contracts';
import { Button } from '../../components/Button';
import { SectionHeader } from '../../components/SectionHeader';
import { toast } from '../../stores/toast';
import { useSessionStore } from '../../stores/session';
import { describeApiError } from '../auth/errorText';
import styles from './settings.module.css';

const THEME_OPTIONS: Array<{ value: SettingsDTO['theme']; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
];

const RETENTION_MIN = 0.7;
const RETENTION_MAX = 0.95;
const RETENTION_STEP = 0.01;

function clampRetention(v: number): number {
  if (!Number.isFinite(v)) return 0.9;
  return Math.min(RETENTION_MAX, Math.max(RETENTION_MIN, Math.round(v * 100) / 100));
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** /settings：账号信息 + 可改设置子集（recallMode / showProgress / theme / targetRetention）+ 登出。 */
export function SettingsPage() {
  const navigate = useNavigate();
  const user = useSessionStore((s) => s.user);
  const settings = useSessionStore((s) => s.settings);
  const patchSettings = useSessionStore((s) => s.patchSettings);
  const logout = useSessionStore((s) => s.logout);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const retentionId = useId();
  const [retentionDraft, setRetentionDraft] = useState(settings.targetRetention);
  useEffect(() => {
    setRetentionDraft(settings.targetRetention);
  }, [settings.targetRetention]);

  const save = async (key: string, patch: SettingsPatch) => {
    setSavingKey(key);
    try {
      await patchSettings(patch);
      toast('已保存', 'success');
    } catch (err) {
      toast(describeApiError(err, '保存失败，请稍后重试'), 'error');
      throw err;
    } finally {
      setSavingKey(null);
    }
  };

  const saveSafe = (key: string, patch: SettingsPatch) => {
    save(key, patch).catch(() => undefined);
  };

  const commitRetention = () => {
    const next = clampRetention(retentionDraft);
    setRetentionDraft(next);
    if (Math.abs(next - settings.targetRetention) < 0.001) return;
    saveSafe('targetRetention', { targetRetention: next });
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      navigate('/login', { replace: true });
    }
  };

  const busy = savingKey !== null;

  return (
    <div className={styles.page} data-testid="settings-page">
      <SectionHeader title="设置" subtitle="账号信息与学习偏好" />

      <section className={styles.card} aria-labelledby="settings-account" data-testid="settings-account">
        <h2 id="settings-account" style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>
          账号信息
        </h2>
        <div className={styles.accountRow}>
          <span className={styles.accountKey}>昵称</span>
          <span className={styles.accountVal} data-testid="settings-displayName">
            {user?.displayName ?? '—'}
          </span>
        </div>
        <div className={styles.accountRow}>
          <span className={styles.accountKey}>邮箱</span>
          <span className={styles.accountVal} data-testid="settings-email">
            {user?.email ?? '—'}
          </span>
        </div>
        <div className={styles.accountRow}>
          <span className={styles.accountKey}>注册时间</span>
          <span className={styles.accountVal} data-testid="settings-createdAt">
            {user?.createdAt ?? '—'}
          </span>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="settings-study" data-testid="settings-study">
        <h2 id="settings-study" style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>
          学习设置
        </h2>

        <div className={styles.row}>
          <div className={styles.rowText}>
            <label className={styles.rowTitle} htmlFor="settings-recallMode">
              回忆模式
            </label>
            <span className={styles.rowHint}>开启时，超出每日上限也不淘汰待复习队列项。</span>
          </div>
          <div className={styles.control}>
            <span className={styles.switch}>
              <input
                id="settings-recallMode"
                type="checkbox"
                role="switch"
                checked={settings.recallMode}
                disabled={busy}
                data-testid="settings-recallMode"
                onChange={(e) => saveSafe('recallMode', { recallMode: e.target.checked })}
              />
              <span className={styles.track} aria-hidden="true" />
            </span>
          </div>
        </div>

        <div className={styles.row}>
          <div className={styles.rowText}>
            <label className={styles.rowTitle} htmlFor="settings-showProgress">
              显示今日进度圆环
            </label>
            <span className={styles.rowHint}>在顶部栏显示今日已答题数 / 每日上限。</span>
          </div>
          <div className={styles.control}>
            <span className={styles.switch}>
              <input
                id="settings-showProgress"
                type="checkbox"
                role="switch"
                checked={settings.showProgress}
                disabled={busy}
                data-testid="settings-showProgress"
                onChange={(e) => saveSafe('showProgress', { showProgress: e.target.checked })}
              />
              <span className={styles.track} aria-hidden="true" />
            </span>
          </div>
        </div>

        <div className={styles.row}>
          <div className={styles.rowText}>
            <span className={styles.rowTitle} id="settings-theme-label">
              外观
            </span>
            <span className={styles.rowHint}>选择界面主题。</span>
          </div>
          <div className={styles.control}>
            <div className={styles.seg} role="radiogroup" aria-labelledby="settings-theme-label" data-testid="settings-theme-group">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.theme === opt.value}
                  className={styles.segBtn}
                  disabled={busy}
                  data-testid={`settings-theme-${opt.value}`}
                  onClick={() => {
                    if (settings.theme !== opt.value) saveSafe('theme', { theme: opt.value });
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={styles.row}>
          <div className={styles.rowText}>
            <label className={styles.rowTitle} htmlFor={retentionId}>
              目标保留率
            </label>
            <span className={styles.rowHint}>FSRS 排程使用的目标记忆保留率（70%–95%）。</span>
          </div>
          <div className={styles.control}>
            <div className={styles.sliderWrap}>
              <div className={styles.sliderHead}>
                <span>70%</span>
                <span className={styles.sliderValue} data-testid="settings-targetRetention-value">
                  {pct(retentionDraft)}
                </span>
                <span>95%</span>
              </div>
              <input
                id={retentionId}
                className={styles.slider}
                type="range"
                min={RETENTION_MIN}
                max={RETENTION_MAX}
                step={RETENTION_STEP}
                value={retentionDraft}
                disabled={busy}
                aria-valuetext={pct(retentionDraft)}
                data-testid="settings-targetRetention"
                onChange={(e) => setRetentionDraft(Number(e.target.value))}
                onPointerUp={commitRetention}
                onKeyUp={commitRetention}
                onBlur={commitRetention}
              />
            </div>
          </div>
        </div>

        {busy ? (
          <p className={styles.savingHint} role="status" data-testid="settings-saving">
            保存中…
          </p>
        ) : null}
      </section>

      <div className={styles.footer}>
        <Button
          variant="danger"
          loading={loggingOut}
          disabled={loggingOut}
          data-testid="settings-logout"
          onClick={handleLogout}
        >
          退出登录
        </Button>
      </div>
    </div>
  );
}

export default SettingsPage;
