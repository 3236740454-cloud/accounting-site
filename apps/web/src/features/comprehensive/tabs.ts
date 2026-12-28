/** 综合素质 7 个顶部 tab 的 id 与标题（05 §6.2 顺序固定）。 */
export const TAB_IDS = ['overview', 'route', 'anchors', 'radar', 'tasks', 'weekly', 'codex'] as const;

export type ComprehensiveTabId = (typeof TAB_IDS)[number];

export interface ComprehensiveTabDef {
  id: ComprehensiveTabId;
  label: string;
}

export const COMPREHENSIVE_TABS: readonly ComprehensiveTabDef[] = [
  { id: 'overview', label: '星系总览' },
  { id: 'route', label: '学习路线' },
  { id: 'anchors', label: '现实锚点' },
  { id: 'radar', label: '记忆雷达' },
  { id: 'tasks', label: '任务台' },
  { id: 'weekly', label: '复盘周报' },
  { id: 'codex', label: '图鉴' },
] as const;

export function isComprehensiveTabId(value: string | null | undefined): value is ComprehensiveTabId {
  return typeof value === 'string' && (TAB_IDS as readonly string[]).includes(value);
}
