import { Hono } from 'hono';
import type { SettingsDTO } from '@accounting/contracts';
import { usersRepo } from '@accounting/db';
import { parseSettings } from '../auth';
import type { AppDeps } from '../deps';
import { unauthorized, validationError } from '../errors';
import { isPlainObject, readJson } from '../http';
import type { AppEnv } from '../types';

/**
 * PATCH /api/settings 只允许这四个字段（02 §3.6）：dailyCap / newRatio 等不在子集内，出现即 400。
 * 逐字段手写校验，不直接 parse 整个 SettingsSchema，避免把未允许字段悄悄合并。
 */
const PATCHABLE_KEYS = new Set(['recallMode', 'showProgress', 'theme', 'targetRetention']);
const THEMES = new Set(['light', 'dark', 'system']);

export function settingsRoutes(deps: AppDeps): Hono<AppEnv> {
  const r = new Hono<AppEnv>();

  r.get('/settings', async (c) => {
    const userId = c.get('userId');
    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');
    const settings: SettingsDTO = parseSettings(user.settings);
    return c.json(settings, 200);
  });

  r.patch('/settings', async (c) => {
    const userId = c.get('userId');
    const raw = await readJson(c);
    if (!isPlainObject(raw)) {
      throw validationError({ issues: [{ path: '', message: 'body must be a JSON object' }] });
    }

    const issues: Array<{ path: string; message: string }> = [];
    const patch: Partial<SettingsDTO> = {};

    for (const key of Object.keys(raw)) {
      if (!PATCHABLE_KEYS.has(key)) {
        issues.push({ path: key, message: 'field is not allowed to be patched' });
      }
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'recallMode')) {
      if (typeof raw.recallMode !== 'boolean') {
        issues.push({ path: 'recallMode', message: 'recallMode must be a boolean' });
      } else {
        patch.recallMode = raw.recallMode;
      }
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'showProgress')) {
      if (typeof raw.showProgress !== 'boolean') {
        issues.push({ path: 'showProgress', message: 'showProgress must be a boolean' });
      } else {
        patch.showProgress = raw.showProgress;
      }
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'theme')) {
      if (typeof raw.theme !== 'string' || !THEMES.has(raw.theme)) {
        issues.push({ path: 'theme', message: 'theme must be one of light, dark, system' });
      } else {
        patch.theme = raw.theme as SettingsDTO['theme'];
      }
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'targetRetention')) {
      const v = raw.targetRetention;
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1) {
        issues.push({ path: 'targetRetention', message: 'targetRetention must be a number in (0, 1]' });
      } else {
        patch.targetRetention = v;
      }
    }
    if (issues.length > 0) throw validationError({ issues });

    const user = await usersRepo.findUserById(deps.db, userId);
    if (!user) throw unauthorized('登录已失效');
    const current = parseSettings(user.settings);
    const next: SettingsDTO = { ...current, ...patch };
    const updated = await usersRepo.updateUserSettings(deps.db, {
      userId,
      settings: next,
      now: deps.clock().toISOString(),
    });
    if (!updated) throw unauthorized('登录已失效');
    return c.json(parseSettings(updated.settings), 200);
  });

  return r;
}
