import { useMemo } from 'react';
import { Graph3D } from '../graph3d/Graph3D';
import { KpDetailCard } from '../KpDetailCard';
import {
  buildKpEdges,
  buildLearningRoute,
  buildOverviewSummary,
  collectRealityAnchors,
  getComprehensiveKps,
  groupKpsByChapter,
  kpPinSet,
} from '../transforms';
import { EmptyState, ErrorNotice, ErrorState, LoadingBlock, ProgressBar, SectionHeader, StatCard } from '../ui';
import { formatPercent } from '../format';
import type { TabProps } from './types';
import styles from '../comprehensive.module.css';

const EMPTY_CHECKED: ReadonlySet<string> = new Set<string>();

export interface OverviewTabProps extends TabProps {
  listMode: boolean;
  onListModeChange: (listMode: boolean) => void;
  selectedKpId: string | null;
  onSelect: (kpId: string) => void;
  detectWebGL?: () => boolean;
  isLowEnd?: () => boolean;
  reducedMotion?: boolean;
}

/** 星系总览：comprehensive KP 节点（useContent）+ 用户图钉高亮/统计 + 3D 知识球（自动降级 2D/列表）。 */
export function OverviewTab({
  content,
  data,
  listMode,
  onListModeChange,
  selectedKpId,
  onSelect,
  detectWebGL,
  isLowEnd,
  reducedMotion,
}: OverviewTabProps) {
  const snapshot = content.status === 'ready' ? content.snapshot : null;
  const kps = useMemo(() => getComprehensiveKps(snapshot), [snapshot]);
  const groups = useMemo(() => groupKpsByChapter(kps, snapshot?.indexes?.comprehensive), [kps, snapshot]);
  const edges = useMemo(() => buildKpEdges(kps), [kps]);
  const anchors = useMemo(() => collectRealityAnchors(kps), [kps]);
  const pins = data.pins.data;
  const pinSet = useMemo(() => kpPinSet(pins), [pins]);
  const summary = useMemo(
    () => buildOverviewSummary(kps, groups, pins, anchors.length),
    [kps, groups, pins, anchors.length],
  );
  const route = useMemo(
    () => buildLearningRoute(snapshot, pins, data.statsQuestions.data, EMPTY_CHECKED, data.todayQueue.data),
    [snapshot, pins, data.statsQuestions.data, data.todayQueue.data],
  );
  const pinnedWeightCoverage = useMemo(() => {
    const total = kps.reduce((sum, kp) => sum + kp.examWeight, 0);
    if (total <= 0) return 0;
    const pinned = kps.filter((kp) => pinSet.has(kp.id)).reduce((sum, kp) => sum + kp.examWeight, 0);
    return Math.min(1, pinned / total);
  }, [kps, pinSet]);

  if (content.status === 'loading') {
    return <LoadingBlock label="正在加载综合素质知识点…" />;
  }
  if (content.status === 'error') {
    return (
      <ErrorState
        message={`综合素质知识点加载失败：${content.error ?? '未知错误'}`}
        onRetry={content.refresh}
      />
    );
  }
  if (kps.length === 0) {
    return (
      <div className={styles.section}>
        <EmptyState
          title="暂无综合素质知识点"
          description="内容仓库还没有发布综合素质（comprehensive）知识点。发布后这里会出现 3D 知识球与节点统计。"
          testId="overview-empty"
        />
      </div>
    );
  }

  const selectedKp = selectedKpId ? kps.find((kp) => kp.id === selectedKpId) ?? null : null;
  const selectedChapter = selectedKp ? groups.find((group) => group.chapterId === selectedKp.chapterId) : undefined;

  return (
    <div className={styles.section}>
      <SectionHeader
        title="星系总览"
        description={`综合素质 ${summary.kpCount} 个知识点，分布在 ${summary.chapterCount} 个章节；现实锚点 ${summary.caseCount} 个，标签 ${summary.tagCount} 个。`}
        aside={<span className={styles.tag}>节点 {summary.kpCount} 个</span>}
      />

      {data.pins.status === 'error' ? (
        <ErrorNotice message={`图钉数据加载失败：${data.pins.error ?? '未知错误'}`} />
      ) : null}

      <div className={styles.statGrid}>
        <StatCard
          label="知识点"
          value={String(summary.kpCount)}
          hint={`已学 ${route.learnedCount} 个 KP · 已掌握 ${route.masteredCount} 个`}
        />
        <StatCard label="章节" value={String(summary.chapterCount)} hint="按学科 index.json 章节顺序" />
        <StatCard label="现实锚点" value={String(summary.caseCount)} hint={`标签 ${summary.tagCount} 个`} />
        <StatCard
          label="已钉选"
          value={String(summary.pinnedCount)}
          hint={
            data.pins.status === 'ready'
              ? `KP 图钉 ${summary.kpPinTotal} · 题目图钉 ${summary.questionPinTotal}`
              : '图钉数据加载中…'
          }
        />
      </div>

      <div className={styles.card}>
        <div className={styles.progress}>
          <ProgressBar
            value={pinnedWeightCoverage}
            label="已钉选节点权重覆盖"
            valueLabel={`已钉选节点覆盖 ${formatPercent(pinnedWeightCoverage)} 考试权重（考试权重 examWeight 之和占比）`}
          />
        </div>
        <ul className={styles.badgeList} aria-label="章节节点分布">
          {groups.map((group) => (
            <li key={group.chapterId}>
              <span className={styles.tag}>
                {group.title}：{group.kps.length}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.toolbar} role="group" aria-label="知识球显示模式">
        <button
          type="button"
          className={`${styles.button} ${!listMode ? styles.buttonActive : ''}`}
          aria-pressed={!listMode}
          onClick={() => onListModeChange(false)}
          data-testid="sphere-mode-3d"
        >
          3D 知识球（自动降级 2D）
        </button>
        <button
          type="button"
          className={`${styles.button} ${listMode ? styles.buttonActive : ''}`}
          aria-pressed={listMode}
          onClick={() => onListModeChange(true)}
          data-testid="sphere-mode-list"
        >
          2D 列表
        </button>
        <span className={styles.sectionDesc}>
          共 {kps.length} 个节点，标签最多显示 30 个；图钉节点高亮为强调色。
        </span>
      </div>

      <Graph3D
        kps={kps}
        edges={edges}
        groups={groups}
        pinnedKpIds={pinSet}
        selectedKpId={selectedKpId}
        onSelect={onSelect}
        listMode={listMode}
        detectWebGL={detectWebGL}
        isLowEnd={isLowEnd}
        reducedMotion={reducedMotion}
      />

      <KpDetailCard
        kp={selectedKp}
        chapterTitle={selectedChapter?.title ?? selectedKp?.chapterId}
        pinned={selectedKp ? pinSet.has(selectedKp.id) : false}
      />
    </div>
  );
}
