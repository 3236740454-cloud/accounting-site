import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  ForgettingItem,
  ForgetMarkKind,
  KpRelationType,
} from '@accounting/contracts';
import { api, ApiClientError } from '../../lib/api';
import { useContent } from '../../lib/content';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { SectionHeader } from '../../components/SectionHeader';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { toast } from '../../stores/toast';
import { DailyBars } from './DailyBars';
import {
  ForgettingCurveChart,
  RelationGraph,
  type CurveMark,
  type GraphEdge,
  type GraphNode,
} from './charts';
import { formatDuration, formatPercent, formatWhen, markDayIndex, subjectLabel } from './labels';
import styles from './InsightsPage.module.css';

const OVERVIEW_DAYS = 30;
const FORGET_DAYS = 30;
const FORGET_LIMIT = 30;

/** KP 关系类型 → RelationGraph 的边类型（先修 / 关联 / 易混）。 */
const GRAPH_EDGE_TYPE: Record<KpRelationType, string> = {
  prereq: 'prerequisite',
  next: 'related',
  contrast: 'related',
  confuse: 'confusable',
  apply: 'related',
};

export function InsightsPage() {
  const content = useContent();
  const snapshot = content.snapshot;

  const [nonce, setNonce] = useState(0);
  const overview = useAsyncData((signal) => api.getInsightsOverview(OVERVIEW_DAYS, signal), [nonce]);
  const forgetting = useAsyncData((signal) => api.getForgetting(FORGET_DAYS, FORGET_LIMIT, signal), [nonce]);
  const refreshAll = useCallback(() => setNonce((n) => n + 1), []);

  const [selectedKpId, setSelectedKpId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const curveRef = useRef<HTMLElement | null>(null);

  const items = forgetting.data?.items ?? [];
  const selectedItem = items.find((i) => i.kpId === selectedKpId) ?? null;
  const selectedKp = selectedKpId ? snapshot?.kps[selectedKpId] ?? null : null;
  const dayKey = forgetting.data?.dayKey ?? overview.data?.dayKey;

  // 默认选中列表第一项；当前选中项被删/失效时回退。
  useEffect(() => {
    if (items.length === 0) return;
    if (selectedKpId && (items.some((i) => i.kpId === selectedKpId) || snapshot?.kps[selectedKpId])) return;
    setSelectedKpId(items[0].kpId);
  }, [items, selectedKpId, snapshot]);

  const summary = useMemo(() => {
    const daily = overview.data?.daily ?? [];
    const reviews = daily.reduce((s, d) => s + d.reviews, 0);
    const correct = daily.reduce((s, d) => s + d.correct, 0);
    const studyMs = daily.reduce((s, d) => s + d.studyMs, 0);
    return { reviews, correct, rate: reviews > 0 ? correct / reviews : null, studyMs };
  }, [overview.data]);

  const kpis = overview.data
    ? [
        { key: 'streak', label: '连续学习', value: `${overview.data.streakDays} 天` },
        { key: 'learned', label: '已学知识点', value: String(overview.data.learnedKpCount) },
        { key: 'reviews', label: `近 ${OVERVIEW_DAYS} 天题数`, value: String(summary.reviews) },
        { key: 'accuracy', label: '正确率', value: summary.rate === null ? '—' : formatPercent(summary.rate) },
        { key: 'duration', label: '学习时长', value: formatDuration(summary.studyMs) },
      ]
    : [];

  const forgetMap = useMemo(() => new Map(items.map((i) => [i.kpId, i])), [items]);

  const graph = useMemo<{ nodes: GraphNode[]; edges: GraphEdge[] }>(() => {
    const nodeMap = new Map<string, GraphNode>();
    for (const item of items) {
      nodeMap.set(item.kpId, {
        kpId: item.kpId,
        title: item.title,
        subject: item.subject,
        learned: item.learned,
        retrievability: item.retrievability,
      });
    }
    const edges: GraphEdge[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const kp = snapshot?.kps[item.kpId];
      if (!kp?.relations?.length) continue;
      for (const rel of kp.relations) {
        if (!rel.target || rel.target === item.kpId) continue;
        if (!nodeMap.has(rel.target)) {
          const known = forgetMap.get(rel.target);
          const targetKp = snapshot?.kps[rel.target];
          if (!known && !targetKp) continue;
          nodeMap.set(rel.target, {
            kpId: rel.target,
            title: known?.title ?? targetKp?.title ?? rel.target,
            subject: known?.subject ?? targetKp?.subject ?? item.subject,
            learned: known?.learned ?? false,
            retrievability: known?.retrievability,
          });
        }
        const key = `${item.kpId}->${rel.target}:${rel.type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ from: item.kpId, to: rel.target, type: GRAPH_EDGE_TYPE[rel.type] ?? 'related' });
      }
    }
    return { nodes: [...nodeMap.values()], edges };
  }, [items, snapshot, forgetMap]);

  const curveMarks = useMemo<CurveMark[]>(() => {
    if (!selectedItem) return [];
    const marks: CurveMark[] = [];
    for (const mark of selectedItem.marks) {
      const day = markDayIndex(dayKey, mark.at, FORGET_DAYS);
      if (day !== null) marks.push({ day, kind: mark.kind === 'forgot' ? '忘了' : '模糊' });
    }
    return marks;
  }, [selectedItem, dayKey]);

  const handleSelectKp = (kpId: string) => {
    setSelectedKpId(kpId);
    const el = curveRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {
        /* jsdom 等环境无滚动实现，忽略 */
      }
    }
  };

  const handleMark = async (item: ForgettingItem, kind: ForgetMarkKind) => {
    setBusy(`${item.kpId}:${kind}`);
    try {
      const res = await api.markForget({ kpId: item.kpId, kind });
      const n = res.adjustedQuestions;
      if (kind === 'forgot') {
        toast(n > 0 ? `已标记「忘了」：相关 ${n} 道题已提前到期` : '已标记「忘了」：该知识点暂无到期题目', 'success');
      } else {
        toast(n > 0 ? `已标记「模糊」：相关 ${n} 道题将安排强化复习` : '已标记「模糊」：该知识点暂无待强化题目', 'success');
      }
      refreshAll();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'NO_LEARNING') {
        toast('该知识点还没有学习记录，先做几道题再标记', 'warn');
      } else if (err instanceof ApiClientError && err.code === 'NOT_FOUND') {
        toast('该知识点不存在或已被删除', 'warn');
      } else {
        toast('标记未成功，请稍后重试', 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleUndo = async (eventId: string) => {
    setBusy(`event:${eventId}`);
    try {
      await api.undoForget(eventId);
      toast('已撤销标记，相关题目的复习计划已恢复', 'success');
      refreshAll();
    } catch {
      toast('撤销未成功，请稍后重试', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.page} data-testid="insights-page">
      <SectionHeader
        as="h1"
        title="学习复盘"
        subtitle="看看记忆正在遗忘什么：掌握度、遗忘曲线与关联图谱。"
      />

      {/* ---------------- 学习概览 ---------------- */}
      <section className={styles.section} aria-labelledby="insights-overview-title" data-testid="overview-section">
        <h2 id="insights-overview-title" className={styles.sectionTitle}>
          学习概览
        </h2>
        {overview.status === 'loading' && !overview.data ? (
          <div className={styles.kpiSkeleton} aria-hidden="true">
            <Skeleton height={76} />
            <Skeleton height={76} />
            <Skeleton height={76} />
          </div>
        ) : overview.status === 'error' && !overview.data ? (
          <ErrorState
            compact
            title="学习概览加载失败"
            message={overview.error ?? '请稍后重试'}
            onRetry={overview.reload}
          />
        ) : overview.data ? (
          <>
            <dl className={styles.kpis} data-testid="insights-kpis">
              {kpis.map((k) => (
                <div key={k.key} className={styles.kpi}>
                  <dt className={styles.kpiLabel}>{k.label}</dt>
                  <dd className={styles.kpiValue} data-testid={`kpi-${k.key}`}>
                    {k.value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className={styles.todayLine}>
              今日已复习 <strong>{overview.data.reviewedToday}</strong> 题 · 统计区间近 {OVERVIEW_DAYS} 天
            </p>
            <div className={styles.overviewGrid}>
              <Card className={styles.panel} flat>
                <h3 className={styles.panelTitle}>近 {OVERVIEW_DAYS} 天每日题量</h3>
                {overview.data.daily.some((d) => d.reviews > 0) ? (
                  <DailyBars daily={overview.data.daily} />
                ) : (
                  <EmptyState
                    compact
                    title="近 30 天还没有做题记录"
                    description="去「今日」做几道题，这里就会出现你的学习柱状图。"
                  />
                )}
              </Card>
              <Card className={styles.panel} flat>
                <h3 className={styles.panelTitle}>最近学习</h3>
                {overview.data.recent.length === 0 ? (
                  <EmptyState
                    compact
                    title="还没有学习记录"
                    description="开始做题后，最近复习的知识点会出现在这里。"
                    action={
                      <Link to="/" className={styles.linkButton}>
                        去今日刷题
                      </Link>
                    }
                  />
                ) : (
                  <ul className={styles.recentList} data-testid="recent-list">
                    {overview.data.recent.map((r) => (
                      <li key={r.kpId} className={styles.recentItem}>
                        <button
                          type="button"
                          className={styles.recentButton}
                          onClick={() => handleSelectKp(r.kpId)}
                          title={`查看「${r.title}」的遗忘曲线`}
                        >
                          <span className={styles.recentTitle}>{r.title}</span>
                          <span className={styles.recentMeta}>
                            <Chip tone="neutral">{subjectLabel(r.subject, snapshot)}</Chip>
                            <span className={styles.recentR}>R {formatPercent(r.retrievability)}</span>
                            <span>{formatWhen(r.lastReviewedAt)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        ) : null}
      </section>

      {/* ---------------- 遗忘曲线 + KP 列表 ---------------- */}
      <section className={styles.section} aria-labelledby="insights-forget-title" data-testid="forget-section">
        <h2 id="insights-forget-title" className={styles.sectionTitle}>
          遗忘曲线与手动标记
        </h2>
        <p className={styles.sectionHint}>
          「忘了」会让相关题目尽快重来；「模糊」会安排强化复习。标错了随时可以撤销。
        </p>
        {forgetting.status === 'loading' && !forgetting.data ? (
          <div aria-hidden="true">
            <Skeleton height={280} />
          </div>
        ) : forgetting.status === 'error' && !forgetting.data ? (
          <ErrorState
            compact
            title="遗忘曲线加载失败"
            message={forgetting.error ?? '请稍后重试'}
            onRetry={forgetting.reload}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="还没有学习记录"
            description="做过题的知识点才会进入遗忘曲线。先去「今日」刷几道题吧。"
            action={
              <Link to="/" className={styles.linkButton}>
                去今日刷题
              </Link>
            }
            data-testid="forget-empty"
          />
        ) : (
          <div className={styles.forgetGrid}>
            <ul className={styles.kpList} data-testid="forgetting-list">
              {items.map((item) => {
                const selected = item.kpId === selectedKpId;
                return (
                  <li
                    key={item.kpId}
                    className={styles.kpItem}
                    data-selected={selected ? 'true' : undefined}
                    data-testid={`kp-item-${item.kpId}`}
                  >
                    <button
                      type="button"
                      className={styles.kpMain}
                      aria-pressed={selected}
                      onClick={() => handleSelectKp(item.kpId)}
                    >
                      <span className={styles.kpTitle}>{item.title}</span>
                      <span className={styles.kpMeta}>
                        <Chip tone="neutral">{subjectLabel(item.subject, snapshot)}</Chip>
                        <span>保持率 {formatPercent(item.retrievability)}</span>
                        <span>稳定度 {item.stability.toFixed(1)} 天</span>
                      </span>
                    </button>
                    <div className={styles.kpActions}>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busy === `${item.kpId}:fuzzy`}
                        disabled={busy !== null && busy !== `${item.kpId}:fuzzy`}
                        onClick={() => void handleMark(item, 'fuzzy')}
                        data-testid={`mark-fuzzy-${item.kpId}`}
                      >
                        模糊
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        loading={busy === `${item.kpId}:forgot`}
                        disabled={busy !== null && busy !== `${item.kpId}:forgot`}
                        onClick={() => void handleMark(item, 'forgot')}
                        data-testid={`mark-forgot-${item.kpId}`}
                      >
                        忘了
                      </Button>
                    </div>
                    {item.marks.length > 0 ? (
                      <ul className={styles.marksList} aria-label="已标记">
                        {item.marks.map((m) => (
                          <li key={m.eventId} className={styles.markRow}>
                            <span className={styles.markText}>
                              {m.kind === 'forgot' ? '忘了' : '模糊'} · {formatWhen(m.at)}
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy === `event:${m.eventId}`}
                              disabled={busy !== null && busy !== `event:${m.eventId}`}
                              onClick={() => void handleUndo(m.eventId)}
                              data-testid={`undo-${m.eventId}`}
                            >
                              撤销
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            <aside className={styles.curveCard} ref={curveRef} id="insights-curve" aria-label="遗忘曲线">
              {selectedItem ? (
                <>
                  <header className={styles.curveHead}>
                    <h3 className={styles.curveTitle}>{selectedItem.title}</h3>
                    <p className={styles.curveMeta}>
                      保持率 {formatPercent(selectedItem.retrievability)} · 稳定度{' '}
                      {selectedItem.stability.toFixed(1)} 天 · 下次到期 {formatWhen(selectedItem.nextDueAt)} ·
                      关联题目 {selectedItem.questionCount} 道
                    </p>
                  </header>
                  {selectedItem.series.length > 0 ? (
                    <ForgettingCurveChart
                      series={selectedItem.series}
                      marks={curveMarks}
                      height={260}
                      ariaLabel={`${selectedItem.title} 未来 ${FORGET_DAYS} 天遗忘曲线`}
                    />
                  ) : (
                    <EmptyState
                      compact
                      title="暂无预测数据"
                      description="该知识点还没有足够的复习记录，过几天再来看。"
                    />
                  )}
                  <div className={styles.curveActions}>
                    <Link
                      to={`/feynman?kp=${encodeURIComponent(selectedItem.kpId)}`}
                      className={styles.linkButton}
                    >
                      去费曼讲解 →
                    </Link>
                  </div>
                </>
              ) : selectedKp ? (
                <EmptyState
                  compact
                  title={selectedKp.title}
                  description="这个知识点还没学过，暂无遗忘曲线。可以先看知识点详情或去费曼讲解。"
                  action={
                    <Link
                      to={`/feynman?kp=${encodeURIComponent(selectedKp.id)}`}
                      className={styles.linkButton}
                    >
                      去费曼讲解
                    </Link>
                  }
                />
              ) : (
                <EmptyState
                  compact
                  title="选择一个知识点"
                  description="点击左侧列表或图谱里的节点查看它的遗忘曲线。"
                />
              )}
            </aside>
          </div>
        )}
      </section>

      {/* ---------------- 关联图谱 ---------------- */}
      <section className={styles.section} aria-labelledby="insights-graph-title" data-testid="graph-section">
        <h2 id="insights-graph-title" className={styles.sectionTitle}>
          关联图谱
        </h2>
        <p className={styles.sectionHint}>
          节点是学过的知识点，连线是知识点之间的关系。点击节点即可选中并查看它的遗忘曲线。
        </p>
        {graph.nodes.length === 0 ? (
          <EmptyState
            compact
            title="还没有可展示的图谱"
            description="学习过知识点并建立关联后，这里会显示它们的关系图。"
          />
        ) : (
          <Card className={styles.graphCard} flat>
            <RelationGraph
              nodes={graph.nodes}
              edges={graph.edges}
              selectedKpId={selectedKpId}
              onSelect={handleSelectKp}
              height={420}
              ariaLabel="知识点关联图谱"
            />
          </Card>
        )}
      </section>
    </div>
  );
}

export default InsightsPage;
