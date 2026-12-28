import { z } from 'zod';

export const SettingsSchema = z.object({
  /** 回忆模式：开启时不因超出上限淘汰 pending 队列项（D6 / I-04）。 */
  recallMode: z.boolean(),
  /** 每日自动推流预算上限，默认 150（D4）。 */
  dailyCap: z.number().int().positive(),
  /** FSRS 目标保留率，默认 0.9（D5）。 */
  targetRetention: z.number().min(0).max(1),
  /** 新题占比，默认 0.4。 */
  newRatio: z.number().min(0).max(1),
  /** 外观偏好。 */
  theme: z.enum(['light', 'dark', 'system']),
  /** 顶部今日进度圆环显示开关。 */
  showProgress: z.boolean(),
});
export type SettingsDTO = z.infer<typeof SettingsSchema>;
/** 02 §2 命名别名（settings 即 SettingsDTO）。 */
export const SettingsDTOSchema = SettingsSchema;
export type Settings = SettingsDTO;

export const SettingsPatchSchema = SettingsSchema.partial();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const DEFAULT_SETTINGS: SettingsDTO = Object.freeze({
  recallMode: true,
  dailyCap: 150,
  targetRetention: 0.9,
  newRatio: 0.4,
  theme: 'system',
  showProgress: true,
});

/** 合并服务端返回或本地持久化的设置，非法字段回退默认值。 */
export function mergeSettings(raw: unknown): SettingsDTO {
  const parsed = SettingsPatchSchema.safeParse(raw ?? {});
  return { ...DEFAULT_SETTINGS, ...(parsed.success ? parsed.data : {}) };
}
