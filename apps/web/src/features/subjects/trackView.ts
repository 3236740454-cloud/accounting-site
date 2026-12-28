import type { Chapter, KnowledgePointDTO } from '@accounting/contracts';

/**
 * 会计学三视图（docs/09 §4，南哥 m01774）：
 * - basic：基础会计学轨道（高校教材）——只看 track==='basic' 的章与 KP；
 * - cpa：CPA 会计——只看 track 缺省/'cpa' 的章与 KP；
 * - all：综合全集——基础章顺序为骨架；带 mergeInto 的基础章并入目标 CPA 章
 *   （CPA 标题 + CPA KP，追加该基础章中无 canonicalId 的基础 KP）；其余基础章隐藏
 *   带 canonicalId 的重复 KP（保留 CPA 说法）；最后按 CPA order 追加未被合并的 CPA 章。
 */
export type AccountingTrackView = 'basic' | 'cpa' | 'all';

export const DEFAULT_ACCOUNTING_VIEW: AccountingTrackView = 'all';

export const ACCOUNTING_VIEW_OPTIONS: ReadonlyArray<{ id: AccountingTrackView; label: string }> = [
  { id: 'basic', label: '基础会计学' },
  { id: 'cpa', label: 'CPA 会计' },
  { id: 'all', label: '综合全集' },
];

export function parseAccountingView(raw: string | null | undefined): AccountingTrackView {
  return raw === 'basic' || raw === 'cpa' || raw === 'all' ? raw : DEFAULT_ACCOUNTING_VIEW;
}

export type ContentTrack = 'cpa' | 'basic';

/** track 缺省 = cpa（向后兼容第一轮内容）。 */
export function trackOf(item: { track?: string | null } | null | undefined): ContentTrack {
  return item?.track === 'basic' ? 'basic' : 'cpa';
}

export interface TrackChapter {
  chapter: Chapter;
  kps: KnowledgePointDTO[];
}

function sortChapters(chapters: Chapter[]): Chapter[] {
  return [...chapters].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function sortKps(list: KnowledgePointDTO[]): KnowledgePointDTO[] {
  return [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** 按视图产出「章节 + 可见 KP 列表」，章节顺序即学习顺序。 */
export function buildAccountingChapters(
  chapters: Chapter[],
  kpsByChapter: ReadonlyMap<string, KnowledgePointDTO[]>,
  view: AccountingTrackView,
): TrackChapter[] {
  const sorted = sortChapters(chapters);
  const basicChapters = sorted.filter((c) => trackOf(c) === 'basic');
  const cpaChapters = sorted.filter((c) => trackOf(c) === 'cpa');
  const kpsOf = (chapterId: string): KnowledgePointDTO[] => sortKps(kpsByChapter.get(chapterId) ?? []);

  if (view === 'basic') {
    return basicChapters.map((chapter) => ({
      chapter,
      kps: kpsOf(chapter.id).filter((kp) => trackOf(kp) === 'basic'),
    }));
  }

  if (view === 'cpa') {
    return cpaChapters.map((chapter) => ({
      chapter,
      kps: kpsOf(chapter.id).filter((kp) => trackOf(kp) === 'cpa'),
    }));
  }

  /* all：基础先行、重复留 CPA */
  const result: TrackChapter[] = [];
  const mergedCpaIds = new Set<string>();
  for (const basic of basicChapters) {
    const own = kpsOf(basic.id).filter((kp) => trackOf(kp) === 'basic');
    const target = basic.mergeInto ? cpaChapters.find((c) => c.id === basic.mergeInto) : undefined;
    if (target) {
      mergedCpaIds.add(target.id);
      const cpaKps = kpsOf(target.id).filter((kp) => trackOf(kp) === 'cpa');
      const extraBasic = own.filter((kp) => !kp.canonicalId);
      result.push({ chapter: target, kps: [...cpaKps, ...extraBasic] });
      continue;
    }
    result.push({ chapter: basic, kps: own.filter((kp) => !kp.canonicalId) });
  }
  for (const cpa of cpaChapters) {
    if (mergedCpaIds.has(cpa.id)) continue;
    result.push({ chapter: cpa, kps: kpsOf(cpa.id).filter((kp) => trackOf(kp) === 'cpa') });
  }
  return result;
}

/** 视图内全部可见 KP（扁平）。 */
export function flattenTrackChapters(trackChapters: TrackChapter[]): KnowledgePointDTO[] {
  return trackChapters.flatMap((t) => t.kps);
}

/**
 * 关系链接视图提示：目标 KP 在当前视图不可见时换一个能看见它的视图。
 * 返回 null 表示无需改 view。
 */
export function linkViewForTarget(
  view: AccountingTrackView,
  target: { track?: string | null; canonicalId?: string | null },
): AccountingTrackView | null {
  const targetTrack = trackOf(target);
  if (targetTrack === 'basic' && target.canonicalId) return 'basic';
  if (targetTrack === 'basic' && view === 'cpa') return 'all';
  if (targetTrack === 'cpa' && view === 'basic') return 'all';
  return null;
}
