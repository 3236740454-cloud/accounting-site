import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { KnowledgePointDTO, QuestionDTO } from '@accounting/contracts';
import { Button } from '../../components/Button';
import { Chip, Tag } from '../../components/Chip';
import { Icon } from '../../components/Icon';
import { QuestionDetail } from '../../components/QuestionDetail';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { api } from '../../lib/api';
import { useContent } from '../../lib/content';
import { toast } from '../../stores/toast';
import { describeApiError } from '../auth/errorText';
import { mergeSynonyms } from './cpaSynonyms';
import { highlightParts, kpAliasHints, searchContent, type HighlightPart } from './search';
import styles from './search.module.css';

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const parts: HighlightPart[] = highlightParts(text, terms);
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className={styles.mark}>
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

function subjectTitleMap(subjects: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  const list = Array.isArray(subjects) ? (subjects as Array<{ id: string; title: string }>) : [];
  for (const s of list) map[s.id] = s.title;
  return map;
}

/** /search?q=：前端内存索引检索（知识点 / 题目两组），无 q 时显示最近搜索。 */
export function SearchPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const q = (params.get('q') ?? '').trim();
  const [input, setInput] = useState(q);
  useEffect(() => {
    setInput(q);
  }, [q]);

  const content = useContent();
  const snapshot = content.snapshot;

  /* 提交上报：TopBar 已上报时带 state.searchLogged=true，此处不再重复。 */
  const loggedKeyRef = useRef<string | null>(null);
  const stateLogged = Boolean((location.state as { searchLogged?: boolean } | null)?.searchLogged);
  useEffect(() => {
    if (!q) return;
    const key = `${location.key}:${q}`;
    if (loggedKeyRef.current === key) return;
    loggedKeyRef.current = key;
    if (stateLogged) return;
    void api.logSearch(q).catch(() => undefined);
  }, [q, location.key, stateLogged]);

  /* v2：内容仓库 synonyms 优先 + 内置 CPA 术语同义词补缺（docs/08 §5.5）。 */
  const synonyms = useMemo(() => mergeSynonyms(snapshot?.synonyms), [snapshot?.synonyms]);
  const results = useMemo(
    () =>
      searchContent(
        snapshot ? { kps: snapshot.kps, questions: snapshot.questions } : null,
        q,
        synonyms,
      ),
    [snapshot, q, synonyms],
  );

  const subjectTitles = useMemo(() => subjectTitleMap(snapshot?.subjects), [snapshot]);
  const kpTitles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [id, kp] of Object.entries(snapshot?.kps ?? {})) map[id] = kp.title;
    return map;
  }, [snapshot]);

  /* 最近搜索（无 q 时展示） */
  const recent = useAsyncData((signal) => api.getRecentSearches(20, signal), []);
  useEffect(() => {
    if (!q) recent.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  /* 加入今日 */
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, true>>({});
  const [detail, setDetail] = useState<QuestionDTO | null>(null);

  const handleAdd = async (question: QuestionDTO) => {
    if (addingId) return;
    setAddingId(question.id);
    try {
      await api.addToQueue({ questionId: question.id, origin: 'search' });
      setAddedIds((prev) => ({ ...prev, [question.id]: true }));
      toast('已加入今日队列', 'success');
    } catch (err) {
      toast(describeApiError(err, '加入失败，请稍后重试'), 'error');
    } finally {
      setAddingId(null);
    }
  };

  const runSearch = (value: string) => {
    const next = value.trim();
    if (!next) {
      navigate('/search');
      return;
    }
    navigate(`/search?q=${encodeURIComponent(next)}`);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    runSearch(input);
  };

  const loading = content.status === 'loading' && !snapshot;
  const loadError = content.status === 'error' && !snapshot;

  return (
    <div className={styles.page} data-testid="search-page">
      <form className={styles.form} role="search" onSubmit={handleSubmit} aria-label="搜索知识点或题目">
        <div className={styles.inputWrap}>
          <span className={styles.inputIcon} aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <input
            className={styles.input}
            type="search"
            name="q"
            value={input}
            placeholder="搜索知识点、题目、关键词…"
            aria-label="搜索关键词"
            data-testid="search-input"
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" data-testid="search-submit">
          搜索
        </Button>
      </form>

      {!q ? (
        <section className={styles.recent} aria-labelledby="search-recent-title" data-testid="search-recent">
          <h2 id="search-recent-title" style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>
            最近搜索
          </h2>
          {recent.status === 'error' && !recent.data ? (
            <ErrorState compact title="最近搜索加载失败" message={recent.error ?? undefined} onRetry={recent.reload} />
          ) : recent.status === 'loading' && !recent.data ? (
            <Skeleton lines={2} height={32} data-testid="search-recent-skeleton" />
          ) : (recent.data ?? []).length === 0 ? (
            <EmptyState
              compact
              title="还没有搜索记录"
              description="输入关键词搜索知识点或题目，搜索记录会出现在这里。"
              icon="search"
              data-testid="search-recent-empty"
            />
          ) : (
            <ul className={styles.recentList}>
              {(recent.data ?? []).map((item) => (
                <li key={item.query}>
                  <button
                    type="button"
                    className={styles.recentBtn}
                    onClick={() => runSearch(item.query)}
                    data-testid="search-recent-item"
                  >
                    <span>{item.query}</span>
                    <span className={styles.recentCount}>×{item.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : loading ? (
        <div data-testid="search-loading">
          <Skeleton lines={5} height={20} />
        </div>
      ) : loadError ? (
        <ErrorState
          title="内容加载失败"
          message={content.error ?? undefined}
          onRetry={content.reload}
          data-testid="search-content-error"
        />
      ) : q && results.kps.length === 0 && results.questions.length === 0 ? (
        <EmptyState
          title={`没有找到与「${q}」相关的内容`}
          description="试试更短的关键词，或换一个同义说法。"
          icon="search"
          action={
            <Button variant="secondary" onClick={() => navigate('/subjects/accounting')}>
              浏览学科
            </Button>
          }
          data-testid="search-empty"
        />
      ) : (
        <>
          <p className={styles.meta} data-testid="search-summary">
            「{q}」共找到 <strong>{results.kps.length}</strong> 个知识点、<strong>{results.questions.length}</strong>{' '}
            道题目
          </p>

          <section className={styles.group} aria-labelledby="search-kps-title" data-testid="search-kps">
            <h2 id="search-kps-title" className={styles.groupHead}>
              知识点 <span className={styles.count}>{results.kps.length}</span>
            </h2>
            {results.kps.length === 0 ? (
              <EmptyState compact title="没有匹配的知识点" icon="book" />
            ) : (
              <ul className={styles.list}>
                {results.kps.map(({ kp }: { kp: KnowledgePointDTO }) => {
                  const aliasHints = kpAliasHints(kp, results.terms);
                  return (
                  <li key={kp.id}>
                      <Link
                        to={`/subjects/${encodeURIComponent(kp.subject)}?${
                          kp.subject === 'accounting' && kp.track === 'basic' ? 'view=basic&' : ''
                        }kp=${encodeURIComponent(kp.id)}#chapter-${encodeURIComponent(kp.chapterId)}`}
                        className={`${styles.card} ${styles.cardLink}`}
                        data-testid="search-kp-item"
                      >
                        <h3 className={styles.title}>
                          <Highlighted text={kp.title} terms={results.terms} />
                        </h3>
                        <span className={styles.subjectTag}>
                          {subjectTitles[kp.subject] ?? kp.subject}
                        </span>
                        {aliasHints.length > 0 ? (
                          <span className={styles.aliasHint} data-testid="search-kp-alias">
                            别名：<Highlighted text={aliasHints.join('、')} terms={results.terms} />
                          </span>
                        ) : null}
                        {kp.summary ? (
                          <p className={styles.summary}>
                            <Highlighted text={kp.summary} terms={results.terms} />
                          </p>
                        ) : null}
                        {kp.tags.length > 0 ? (
                          <span className={styles.tags}>
                            {kp.tags.slice(0, 4).map((t) => (
                              <Tag key={t} tone="neutral">
                                <Highlighted text={t} terms={results.terms} />
                              </Tag>
                            ))}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={styles.group} aria-labelledby="search-questions-title" data-testid="search-questions">
            <h2 id="search-questions-title" className={styles.groupHead}>
              题目 <span className={styles.count}>{results.questions.length}</span>
            </h2>
            {results.questions.length === 0 ? (
              <EmptyState compact title="没有匹配的题目" icon="grid" />
            ) : (
              <ul className={styles.list}>
                {results.questions.map(({ question }: { question: QuestionDTO }) => {
                  const added = Boolean(addedIds[question.id]);
                  return (
                    <li key={question.id} className={styles.card} data-testid="search-question-item">
                      <div className={styles.qHead}>
                        <button
                          type="button"
                          className={styles.qStemBtn}
                          onClick={() => setDetail(question)}
                          aria-label={`查看题目：${question.stem}`}
                        >
                          <span className={styles.title}>
                            <Highlighted text={question.stem} terms={results.terms} />
                          </span>
                        </button>
                        <div className={styles.qActions}>
                          {added ? (
                            <>
                              <span className={styles.addedTag} data-testid="search-added-tag">
                                <Icon name="check" size={14} /> 已加入
                              </span>
                              <Link to="/" className={styles.goToday} data-testid="search-go-today">
                                去今日 →
                              </Link>
                            </>
                          ) : (
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={addingId === question.id}
                              disabled={addingId !== null}
                              onClick={() => void handleAdd(question)}
                              data-testid={`search-add-${question.id}`}
                            >
                              加入今日
                            </Button>
                          )}
                        </div>
                      </div>
                      <span className={styles.subjectTag}>
                        {subjectTitles[question.subject] ?? question.subject} · {question.kpIds.map((id) => kpTitles[id] ?? id).join('、')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {q ? (
        <div>
          <Chip onClick={() => navigate('/')}>去今日刷题</Chip>
        </div>
      ) : null}

      <QuestionDetail
        question={detail}
        open={!!detail}
        onClose={() => setDetail(null)}
        client={api}
        kpTitles={kpTitles}
        added={detail ? Boolean(addedIds[detail.id]) : false}
        onAdded={(questionId) => setAddedIds((prev) => ({ ...prev, [questionId]: true }))}
      />
    </div>
  );
}

export default SearchPage;
