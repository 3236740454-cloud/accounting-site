import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { KnowledgePointDTO, QuestionDTO, QuestionStat, SubjectIndex, SubjectInfo } from '@accounting/contracts';
import { BlocksRenderer } from '../../components/Blocks';
import { Button } from '../../components/Button';
import { Tag } from '../../components/Chip';
import { Icon } from '../../components/Icon';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { SectionHeader } from '../../components/SectionHeader';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { api } from '../../lib/api';
import { useContent } from '../../lib/content';
import { toast } from '../../stores/toast';
import { describeApiError } from '../auth/errorText';
import { KpExtras } from './KpExtras';
import {
  ACCOUNTING_VIEW_OPTIONS,
  buildAccountingChapters,
  parseAccountingView,
  trackOf,
  type AccountingTrackView,
} from './trackView';
import styles from './subject.module.css';

export type KpMastery = 'new' | 'learning' | 'mastered';

const MASTERY_LABEL: Record<KpMastery, string> = {
  new: '未练',
  learning: '练习中',
  mastered: '已掌握',
};

/** KP 掌握度：无作答→未练；已作答题全部正确率≥80%→已掌握；否则练习中。 */
export function computeKpMastery(
  kpId: string,
  questionsByKp: Map<string, QuestionDTO[]>,
  statsByQuestion: Map<string, QuestionStat> | null,
): KpMastery {
  if (!statsByQuestion) return 'new';
  const qs = questionsByKp.get(kpId) ?? [];
  const attempted = qs.filter((q) => (statsByQuestion.get(q.id)?.attempts ?? 0) > 0);
  if (attempted.length === 0) return 'new';
  const good = attempted.every((q) => {
    const stat = statsByQuestion.get(q.id);
    if (!stat || stat.attempts <= 0) return false;
    return stat.wrong / stat.attempts <= 0.2;
  });
  return good ? 'mastered' : 'learning';
}

function masteryClass(m: KpMastery): string {
  if (m === 'mastered') return `${styles.kpBadge} ${styles.kpBadgeMastered}`;
  if (m === 'learning') return `${styles.kpBadge} ${styles.kpBadgeLearning}`;
  return styles.kpBadge;
}

/** /subjects/:subjectId：KPI 小条 + 章节分组 KP 卡 + 展开详情（blocks）+ 加入今日。 */
export function SubjectPage() {
  const { subjectId = '' } = useParams<{ subjectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const content = useContent();
  const snapshot = content.snapshot;

  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const isAccounting = subjectId === 'accounting';
  const view: AccountingTrackView = parseAccountingView(search.get('view'));

  /* 未知学科 / 综合素质分流 */
  const subjectInfo: SubjectInfo | undefined = snapshot?.subjects?.find((s) => s.id === subjectId);
  const knownIds = useMemo(() => new Set<string>((snapshot?.subjects ?? []).map((s) => s.id)), [snapshot]);
  const isKnown = knownIds.has(subjectId);

  const statsState = useAsyncData((signal) => api.getStatsQuestions(500, signal), [subjectId]);
  const statsByQuestion = useMemo(() => {
    if (!statsState.data) return null;
    const map = new Map<string, QuestionStat>();
    for (const stat of statsState.data) map.set(stat.questionId, stat);
    return map;
  }, [statsState.data]);

  const index: SubjectIndex | undefined = snapshot?.indexes?.[subjectId];
  const chapters = useMemo(
    () => [...(index?.chapters ?? [])].sort((a, b) => a.order - b.order),
    [index],
  );
  const kps = useMemo(
    () => Object.values(snapshot?.kps ?? {}).filter((kp) => kp.subject === subjectId),
    [snapshot, subjectId],
  );
  const kpsByChapter = useMemo(() => {
    const map = new Map<string, KnowledgePointDTO[]>();
    for (const kp of kps) {
      const list = map.get(kp.chapterId) ?? [];
      list.push(kp);
      map.set(kp.chapterId, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return map;
  }, [kps]);

  /* 会计学三视图（docs/09 §4）：基础会计学 / CPA 会计 / 综合全集 */
  const trackChapters = useMemo(
    () => (isAccounting ? buildAccountingChapters(index?.chapters ?? [], kpsByChapter, view) : null),
    [isAccounting, index, kpsByChapter, view],
  );
  const viewChapters = useMemo(
    () => (trackChapters ? trackChapters.map((t) => t.chapter) : chapters),
    [trackChapters, chapters],
  );
  const viewKpsByChapter = useMemo(() => {
    if (!trackChapters) return null;
    const map = new Map<string, KnowledgePointDTO[]>();
    for (const t of trackChapters) map.set(t.chapter.id, t.kps);
    return map;
  }, [trackChapters]);
  const viewKps = useMemo(
    () => (trackChapters ? trackChapters.flatMap((t) => t.kps) : kps),
    [trackChapters, kps],
  );

  const questionsByKp = useMemo(() => {
    const map = new Map<string, QuestionDTO[]>();
    for (const q of Object.values(snapshot?.questions ?? {})) {
      if (q.subject !== subjectId) continue;
      for (const kpId of q.kpIds) {
        const list = map.get(kpId) ?? [];
        list.push(q);
        map.set(kpId, list);
      }
    }
    return map;
  }, [snapshot, subjectId]);

  const questionCount = useMemo(() => {
    const list = Object.values(snapshot?.questions ?? {}).filter((q) => q.subject === subjectId);
    if (!isAccounting) return list.length;
    if (view === 'basic') return list.filter((q) => q.track === 'basic').length;
    if (view === 'cpa') return list.filter((q) => q.track !== 'basic').length;
    return list.length;
  }, [snapshot, subjectId, isAccounting, view]);

  const masteryByKp = useMemo(() => {
    const map = new Map<string, KpMastery>();
    for (const kp of viewKps) map.set(kp.id, computeKpMastery(kp.id, questionsByKp, statsByQuestion));
    return map;
  }, [viewKps, questionsByKp, statsByQuestion]);

  const masteredCount = useMemo(
    () => [...masteryByKp.values()].filter((m) => m === 'mastered').length,
    [masteryByKp],
  );

  /* 展开状态 + 深链 ?kp= */
  const kpParam = search.get('kp');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const scrolledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!kpParam || !snapshot?.kps?.[kpParam]) return;
    setExpanded((prev) => (prev[kpParam] ? prev : { ...prev, [kpParam]: true }));
    setHighlightId(kpParam);
    if (scrolledRef.current === kpParam) return;
    scrolledRef.current = kpParam;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`kp-${kpParam}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'start', behavior: 'auto' });
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [kpParam, snapshot]);

  const toggle = useCallback((kpId: string) => {
    setExpanded((prev) => ({ ...prev, [kpId]: !prev[kpId] }));
  }, []);

  /* 加入今日（按该 KP 的第一道关联题，origin=search） */
  const [addingKp, setAddingKp] = useState<string | null>(null);
  const [addedKps, setAddedKps] = useState<Record<string, true>>({});

  const handleAdd = async (kp: KnowledgePointDTO) => {
    const list = questionsByKp.get(kp.id) ?? [];
    const first = list[0];
    if (!first) {
      toast('该知识点暂无关联题目', 'info');
      return;
    }
    if (addingKp) return;
    setAddingKp(kp.id);
    try {
      await api.addToQueue({ questionId: first.id, origin: 'search' });
      setAddedKps((prev) => ({ ...prev, [kp.id]: true }));
      toast('已加入今日队列', 'success');
    } catch (err) {
      toast(describeApiError(err, '加入失败，请稍后重试'), 'error');
    } finally {
      setAddingKp(null);
    }
  };

  if (subjectId === 'comprehensive') {
    return <Navigate to="/subjects/comprehensive" replace />;
  }

  if (!snapshot) {
    if (content.status === 'error') {
      return (
        <div className={styles.page} data-testid="subject-page-error">
          <ErrorState title="内容加载失败" message={content.error ?? undefined} onRetry={content.reload} />
        </div>
      );
    }
    return (
      <div className={styles.page} data-testid="subject-page-loading">
        <Skeleton lines={2} height={24} />
        <Skeleton lines={4} height={56} />
        <Skeleton lines={6} height={18} />
      </div>
    );
  }

  if (!isKnown) {
    return (
      <div className={styles.page} data-testid="subject-page">
        <EmptyState
          title="未找到该学科"
          description={`没有名为「${subjectId}」的学科，可能链接有误。`}
          icon="book"
          action={
            <Button variant="primary" onClick={() => navigate('/subjects')}>
              查看全部学科
            </Button>
          }
          data-testid="subject-unknown"
        />
      </div>
    );
  }

  const statsOk = statsState.status === 'success' && statsByQuestion !== null;
  const title = subjectInfo?.title ?? subjectId;

  return (
    <div className={styles.page} data-testid="subject-page" data-subject={subjectId}>
      <SectionHeader
        as="h1"
        title={title}
        subtitle="按章节浏览知识点，展开查看详情并加入今日队列"
      />

      {isAccounting ? (
        <nav className={styles.trackTabs} aria-label="会计学内容范围" data-testid="track-tabs">
          {ACCOUNTING_VIEW_OPTIONS.map((opt) => {
            const active = view === opt.id;
            return (
              <Link
                key={opt.id}
                to={`/subjects/accounting?view=${opt.id}`}
                className={`${styles.trackTab} ${active ? styles.trackTabActive : ''}`}
                aria-current={active ? 'page' : undefined}
                data-testid={`track-tab-${opt.id}`}
              >
                {opt.label}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <dl className={styles.kpis} aria-label="学科概览" data-testid="subject-kpis">
        <div className={styles.kpi}>
          <dt className={styles.kpiLabel}>章节</dt>
          <dd className={styles.kpiValue} data-testid="kpi-chapters">
            {viewChapters.length}
          </dd>
        </div>
        <div className={styles.kpi}>
          <dt className={styles.kpiLabel}>知识点</dt>
          <dd className={styles.kpiValue} data-testid="kpi-kps">
            {viewKps.length}
          </dd>
        </div>
        <div className={styles.kpi}>
          <dt className={styles.kpiLabel}>题目</dt>
          <dd className={styles.kpiValue} data-testid="kpi-questions">
            {questionCount}
          </dd>
        </div>
        <div className={styles.kpi}>
          <dt className={styles.kpiLabel}>已掌握</dt>
          <dd className={styles.kpiValue} data-testid="kpi-mastered">
            {statsOk ? masteredCount : statsState.status === 'error' ? '—' : '…'}
          </dd>
        </div>
      </dl>

      {viewChapters.length > 0 ? (
        <nav aria-label="章节目录">
          <ol className={styles.toc}>
            {viewChapters.map((ch, i) => (
              <li key={ch.id}>
                <a className={styles.tocLink} href={`#chapter-${encodeURIComponent(ch.id)}`}>
                  <span className={styles.tocIndex}>{i + 1}</span>
                  {ch.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      {viewChapters.length === 0 ? (
        <EmptyState title="本学科暂无章节内容" description="内容编译完成后会出现在这里。" icon="book" />
      ) : (
        viewChapters.map((ch) => {
          const list = viewKpsByChapter
            ? (viewKpsByChapter.get(ch.id) ?? [])
            : (kpsByChapter.get(ch.id) ?? ch.kpIds.map((id) => snapshot.kps?.[id]).filter((x): x is KnowledgePointDTO => Boolean(x)));
          const ordered = list.length > 0 ? list : [];
          return (
            <section key={ch.id} id={`chapter-${ch.id}`} className={styles.chapter} aria-labelledby={`ch-title-${ch.id}`}>
              <div className={styles.chapterHead}>
                <h2 id={`ch-title-${ch.id}`} className={styles.chapterTitle}>
                  {ch.title}
                </h2>
                <span className={styles.chapterCount}>{ordered.length} 个知识点</span>
              </div>
              {ordered.length === 0 ? (
                <EmptyState compact title="本章节暂无知识点" icon="book" />
              ) : (
                <div className={styles.chapterBody}>
                  {ordered.map((kp) => {
                    const open = Boolean(expanded[kp.id]);
                    const mastery = masteryByKp.get(kp.id) ?? 'new';
                    const added = Boolean(addedKps[kp.id]);
                    const linkedQuestions = questionsByKp.get(kp.id) ?? [];
                    const highlighted = highlightId === kp.id;
                    return (
                      <article
                        key={kp.id}
                        id={`kp-${kp.id}`}
                        className={`${styles.kpCard} ${highlighted ? styles.kpCardHighlight : ''}`}
                        data-testid={`kp-card-${kp.id}`}
                      >
                        <div className={styles.kpHead}>
                          <button
                            type="button"
                            className={styles.kpToggle}
                            aria-expanded={open}
                            aria-controls={`kp-body-${kp.id}`}
                            data-testid={`kp-toggle-${kp.id}`}
                            onClick={() => toggle(kp.id)}
                          >
                            <span className={`${styles.kpChevron} ${open ? styles.kpChevronOpen : ''}`} aria-hidden="true">
                              <Icon name="chevron-right" size={16} />
                            </span>
                            <span className={styles.kpTitle}>{kp.title}</span>
                          </button>
                          <div className={styles.kpMeta}>
                            {isAccounting && view === 'all' ? (
                              <span
                                className={`${styles.kpBadge} ${styles.trackBadge} ${
                                  trackOf(kp) === 'basic' ? styles.trackBadgeBasic : styles.trackBadgeCpa
                                }`}
                                data-testid={`kp-track-${kp.id}`}
                              >
                                {trackOf(kp) === 'basic' ? '基础会计学' : 'CPA 会计'}
                              </span>
                            ) : null}
                            <span className={masteryClass(mastery)} data-testid={`kp-mastery-${kp.id}`}>
                              {MASTERY_LABEL[mastery]}
                            </span>
                            <span className={styles.kpBadge}>{linkedQuestions.length} 题</span>
                          </div>
                        </div>

                        {kp.summary ? <p className={styles.kpSummary}>{kp.summary}</p> : null}
                        {kp.tags.length > 0 ? (
                          <div className={styles.kpTags}>
                            {kp.tags.slice(0, 5).map((t) => (
                              <Tag key={t}>{t}</Tag>
                            ))}
                          </div>
                        ) : null}

                        {open ? (
                          <div id={`kp-body-${kp.id}`} className={styles.kpBody} data-testid={`kp-body-${kp.id}`}>
                            <BlocksRenderer blocks={kp.blocks} />
                            <KpExtras kp={kp} kps={snapshot.kps} view={isAccounting ? view : undefined} />
                            <div className={styles.kpActions}>
                              {added ? (
                                <>
                                  <span className={styles.kpBadge}>已加入今日</span>
                                  <Link to="/" className={styles.tocLink}>
                                    去今日 →
                                  </Link>
                                </>
                              ) : (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  loading={addingKp === kp.id}
                                  disabled={addingKp !== null || linkedQuestions.length === 0}
                                  title={linkedQuestions.length === 0 ? '该知识点暂无关联题目' : undefined}
                                  onClick={() => void handleAdd(kp)}
                                  data-testid={`kp-add-${kp.id}`}
                                >
                                  加入今日
                                </Button>
                              )}
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

export default SubjectPage;
