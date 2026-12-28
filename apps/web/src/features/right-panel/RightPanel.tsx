import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { QuestionDTO } from '@accounting/contracts';
import { api } from '../../lib/api';
import { aggregateErrorByKp, useContent } from '../../lib/content';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { QuestionDetail } from '../../components/QuestionDetail';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import styles from './right-panel.module.css';

export interface RightPanelProps {
  /** 在移动端抽屉内渲染：去掉 sticky/固定高度。 */
  inDrawer?: boolean;
}

function truncate(text: string, max = 44): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function formatRate(rate: number): string {
  if (!Number.isFinite(rate)) return '—';
  return `${Math.round(rate * 100)}%`;
}

/* ---------------- 1. 错题前 10 ---------------- */

function MistakesSection({
  mistakes,
  status,
  error,
  reload,
  questionOf,
  onPick,
}: {
  mistakes: Array<{ questionId: string; wrongCount: number; lastWrongAt: string | null }> | null;
  status: 'loading' | 'success' | 'error';
  error: string | null;
  reload: () => void;
  questionOf: (id: string) => QuestionDTO | undefined;
  onPick: (question: QuestionDTO, questionId: string) => void;
}) {
  const top = (mistakes ?? []).slice(0, 10);
  return (
    <section className={styles.section} aria-labelledby="rp-mistakes" data-testid="rp-mistakes">
      <div className={styles.sectionHead}>
        <h2 id="rp-mistakes" className={styles.sectionTitle}>
          错题
        </h2>
        {status === 'success' ? <span className={styles.sectionCount}>{top.length}/10</span> : null}
      </div>
      {status === 'loading' && !mistakes ? (
        <Skeleton lines={4} height={14} data-testid="rp-mistakes-skeleton" />
      ) : status === 'error' && !mistakes ? (
        <ErrorState compact title="错题加载失败" message={error ?? undefined} onRetry={reload} />
      ) : top.length === 0 ? (
        <EmptyState compact title="暂无错题" description="做错的题会自动出现在这里。" icon="check" />
      ) : (
        <ul className={styles.list}>
          {top.map((m) => {
            const q = questionOf(m.questionId);
            return (
              <li key={m.questionId}>
                <button type="button" className={styles.item} onClick={() => onPick(q as QuestionDTO, m.questionId)}>
                  <span className={styles.itemTitle}>{q ? truncate(q.stem) : truncate(m.questionId)}</span>
                  <span className={styles.itemMeta}>
                    <span className={styles.badge}>错 {m.wrongCount} 次</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---------------- 2. 易错点 top 10 ---------------- */

function WeakKpsSection({
  rows,
  contentReady,
  status,
  error,
  reload,
  titleOf,
  onPick,
}: {
  rows: Array<{ kpId: string; errorRate: number; attempts: number; wrong: number; questionCount: number }>;
  contentReady: boolean;
  status: 'loading' | 'success' | 'error';
  error: string | null;
  reload: () => void;
  titleOf: (kpId: string) => string | undefined;
  onPick: (kpId: string) => void;
}) {
  return (
    <section className={styles.section} aria-labelledby="rp-weak-kps" data-testid="rp-weak-kps">
      <div className={styles.sectionHead}>
        <h2 id="rp-weak-kps" className={styles.sectionTitle}>
          易错点
        </h2>
        {status === 'success' && contentReady ? <span className={styles.sectionCount}>{rows.length}/10</span> : null}
      </div>
      {status === 'error' && !contentReady ? (
        <ErrorState compact title="易错点加载失败" message={error ?? undefined} onRetry={reload} />
      ) : !contentReady || status === 'loading' ? (
        <Skeleton lines={4} height={14} data-testid="rp-weak-kps-skeleton" />
      ) : rows.length === 0 ? (
        <EmptyState compact title="暂无易错点" description="作答后按知识点统计错误率。" icon="target" />
      ) : (
        <ul className={styles.list}>
          {rows.map((row) => (
            <li key={row.kpId}>
              <button type="button" className={styles.item} onClick={() => onPick(row.kpId)}>
                <span className={styles.itemTitle}>{titleOf(row.kpId) ?? row.kpId}</span>
                <span className={styles.itemMeta}>
                  <span className={styles.rate}>错误率 {formatRate(row.errorRate)}</span>
                  <span>· 作答 {row.attempts} 次</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- 3. 近日重复搜索 ---------------- */

function RecentSearchesSection({
  searches,
  status,
  error,
  reload,
  onPick,
}: {
  searches: Array<{ query: string; count: number; lastAt: string }> | null;
  status: 'loading' | 'success' | 'error';
  error: string | null;
  reload: () => void;
  onPick: (query: string) => void;
}) {
  const top = (searches ?? []).filter((s) => s.count >= 2).slice(0, 10);
  return (
    <section className={styles.section} aria-labelledby="rp-recent-searches" data-testid="rp-recent-searches">
      <div className={styles.sectionHead}>
        <h2 id="rp-recent-searches" className={styles.sectionTitle}>
          近日重复搜索
        </h2>
        {status === 'success' ? <span className={styles.sectionCount}>{top.length}/10</span> : null}
      </div>
      {status === 'loading' && !searches ? (
        <Skeleton lines={3} height={14} data-testid="rp-searches-skeleton" />
      ) : status === 'error' && !searches ? (
        <ErrorState compact title="搜索记录加载失败" message={error ?? undefined} onRetry={reload} />
      ) : top.length === 0 ? (
        <EmptyState compact title="暂无重复搜索" description="搜索两次以上的词会出现在这里。" icon="search" />
      ) : (
        <ul className={styles.list}>
          {top.map((s) => (
            <li key={s.query}>
              <button type="button" className={styles.item} onClick={() => onPick(s.query)}>
                <span className={styles.itemTitle}>{s.query}</span>
                <span className={styles.itemMeta}>
                  <span>搜索 {s.count} 次</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- 4. 重复做错 ---------------- */

function RepeatWrongSection({
  mistakes,
  status,
  error,
  reload,
  questionOf,
  onPick,
}: {
  mistakes: Array<{ questionId: string; wrongCount: number; lastWrongAt: string | null }> | null;
  status: 'loading' | 'success' | 'error';
  error: string | null;
  reload: () => void;
  questionOf: (id: string) => QuestionDTO | undefined;
  onPick: (question: QuestionDTO, questionId: string) => void;
}) {
  const top = (mistakes ?? []).filter((m) => m.wrongCount >= 2).slice(0, 10);
  return (
    <section className={styles.section} aria-labelledby="rp-repeat-wrong" data-testid="rp-repeat-wrong">
      <div className={styles.sectionHead}>
        <h2 id="rp-repeat-wrong" className={styles.sectionTitle}>
          重复做错
        </h2>
        {status === 'success' ? <span className={styles.sectionCount}>{top.length}/10</span> : null}
      </div>
      {status === 'loading' && !mistakes ? (
        <Skeleton lines={3} height={14} data-testid="rp-repeat-skeleton" />
      ) : status === 'error' && !mistakes ? (
        <ErrorState compact title="重复做错加载失败" message={error ?? undefined} onRetry={reload} />
      ) : top.length === 0 ? (
        <EmptyState compact title="暂无重复做错" description="同一题错两次及以上会出现在这里。" icon="refresh" />
      ) : (
        <ul className={styles.list}>
          {top.map((m) => {
            const q = questionOf(m.questionId);
            return (
              <li key={m.questionId}>
                <button type="button" className={styles.item} onClick={() => onPick(q as QuestionDTO, m.questionId)}>
                  <span className={styles.itemTitle}>{q ? truncate(q.stem) : truncate(m.questionId)}</span>
                  <span className={styles.itemMeta}>
                    <span className={styles.badge}>错 {m.wrongCount} 次</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * 右侧面板（05 §3.1，≥1024 常驻 300px sticky）：
 * 1) 错题前 10（api.getMistakes(30)）—— 点击打开题目详情，可加入今日；
 * 2) 易错点 top10（api.getStatsQuestions 的题目统计按 KP 聚合；内容未加载时骨架）；
 * 3) 近日重复搜索（api.getRecentSearches，count>=2 前 10）—— 点击进入搜索页并回填；
 * 4) 重复做错（mistakes 中 wrongCount>=2 前 10）。
 * 每个模块独立请求、独立错误态，失败不拖垮其它模块。
 */
export function RightPanel({ inDrawer = false }: RightPanelProps) {
  const navigate = useNavigate();
  const content = useContent();
  const snapshot = content.snapshot;
  const contentReady = !!snapshot;

  const mistakesState = useAsyncData((signal) => api.getMistakes(30, signal));
  const statsState = useAsyncData((signal) => api.getStatsQuestions(100, signal));
  const searchesState = useAsyncData((signal) => api.getRecentSearches(10, signal));

  const [picked, setPicked] = useState<{ question: QuestionDTO | null; questionId: string } | null>(null);

  const questionOf = (id: string): QuestionDTO | undefined => snapshot?.questions?.[id];
  const kpTitleOf = (kpId: string): string | undefined => snapshot?.kps?.[kpId]?.title;
  const kpTitles = useMemo(() => {
    const map: Record<string, string> = {};
    if (snapshot) {
      for (const [id, kp] of Object.entries(snapshot.kps ?? {})) map[id] = kp.title;
    }
    return map;
  }, [snapshot]);

  const weakKps = useMemo(
    () => aggregateErrorByKp(statsState.data, snapshot, 10),
    [statsState.data, snapshot],
  );

  const handlePickQuestion = (question: QuestionDTO | undefined, questionId: string) => {
    if (!question) return;
    setPicked({ question, questionId });
  };

  const handlePickWkp = (kpId: string) => {
    const kp = snapshot?.kps?.[kpId];
    if (!kp) return;
    const viewQuery = kp.subject === 'accounting' && kp.track === 'basic' ? 'view=basic&' : '';
    navigate(`/subjects/${encodeURIComponent(kp.subject)}?${viewQuery}kp=${encodeURIComponent(kpId)}`);
  };

  const handlePickSearch = (query: string) => {
    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  const mistakes = mistakesState.data;

  return (
    <aside
      className={`${styles.panel} ${inDrawer ? styles.inDrawer : ''}`}
      aria-label="学习面板"
      data-testid={inDrawer ? 'right-panel-drawer' : 'right-panel'}
    >
      <MistakesSection
        mistakes={mistakes}
        status={mistakesState.status}
        error={mistakesState.error}
        reload={mistakesState.reload}
        questionOf={questionOf}
        onPick={handlePickQuestion}
      />
      <WeakKpsSection
        rows={weakKps}
        contentReady={contentReady}
        status={statsState.status}
        error={statsState.error}
        reload={statsState.reload}
        titleOf={kpTitleOf}
        onPick={handlePickWkp}
      />
      <RecentSearchesSection
        searches={searchesState.data}
        status={searchesState.status}
        error={searchesState.error}
        reload={searchesState.reload}
        onPick={handlePickSearch}
      />
      <RepeatWrongSection
        mistakes={mistakes}
        status={mistakesState.status}
        error={mistakesState.error}
        reload={mistakesState.reload}
        questionOf={questionOf}
        onPick={handlePickQuestion}
      />

      <QuestionDetail
        question={picked?.question ?? null}
        open={!!picked?.question}
        onClose={() => setPicked(null)}
        client={api}
        kpTitles={kpTitles}
      />
    </aside>
  );
}

export default RightPanel;
