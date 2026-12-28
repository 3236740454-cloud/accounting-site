import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  FeynmanNote,
  FeynmanNotesResponse,
  FeynmanReviewResponse,
  FeynmanVerdict,
  KnowledgePointDTO,
} from '@accounting/contracts';
import { api, ApiClientError } from '../../lib/api';
import { useContent } from '../../lib/content';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { Icon } from '../../components/Icon';
import { SectionHeader } from '../../components/SectionHeader';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { toast } from '../../stores/toast';
import { formatWhen, subjectLabel } from '../insights/labels';
import { useSpeechRecognition } from './useSpeechRecognition';
import styles from './FeynmanPage.module.css';

const VERDICT_META: Record<FeynmanVerdict, { label: string; tone: 'success' | 'warn' | 'danger' }> = {
  solid: { label: '扎实', tone: 'success' },
  partial: { label: '基本掌握', tone: 'warn' },
  weak: { label: '需要加强', tone: 'danger' },
};

/** 语音片段追加：中英混排时仅在两侧都是 ASCII 字母数字时补一个空格。 */
export function appendSpeechText(prev: string, chunk: string): string {
  const piece = chunk.trim();
  if (!piece) return prev;
  if (!prev) return piece;
  const needSpace = /[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(piece);
  return prev + (needSpace ? ' ' : '') + piece;
}

function describeReviewError(err: unknown): { message: string; serviceDown: boolean } {
  if (err instanceof ApiClientError) {
    if (err.status === 0 || err.code === 'NETWORK') {
      return { message: '网络异常，批改服务暂不可用，讲稿可先保存。', serviceDown: true };
    }
    if (err.code === 'LLM_UNAVAILABLE' || err.status === 502 || err.status === 503 || err.status === 504) {
      return { message: '批改服务暂不可用，讲稿可先保存。', serviceDown: true };
    }
    if (err.code === 'RATE_LIMITED' || err.status === 429) {
      return { message: '请求太频繁，请稍等片刻再提交批改。', serviceDown: false };
    }
    if (err.code === 'UNAUTHORIZED' || err.status === 401) {
      return { message: '登录已过期，请重新登录后再提交批改。', serviceDown: false };
    }
    if (err.status === 400) {
      return { message: '讲稿内容不符合要求，请检查后再试。', serviceDown: false };
    }
    return { message: '批改失败，请稍后重试。', serviceDown: false };
  }
  return { message: '批改服务暂不可用，讲稿可先保存。', serviceDown: true };
}

interface ResultSectionProps {
  title: string;
  items: string[];
  empty: string;
}

function ResultSection({ title, items, empty }: ResultSectionProps) {
  return (
    <section className={styles.resultSection} aria-label={title}>
      <h3 className={styles.resultTitle}>{title}</h3>
      {items.length > 0 ? (
        <ul className={styles.resultList}>
          {items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className={styles.resultEmpty}>{empty}</p>
      )}
    </section>
  );
}

function NoteReview({ note }: { note: FeynmanNote }) {
  if (!note.review) return null;
  const verdict = VERDICT_META[note.review.verdict]?.label ?? note.review.verdict;
  return (
    <div className={styles.noteReview}>
      <p className={styles.noteVerdict}>
        结论：{verdict}（{note.review.score} 分）
      </p>
      <ResultSection title="亮点" items={note.review.strengths} empty="这次没有评出亮点。" />
      <ResultSection title="漏洞" items={note.review.gaps} empty="没有发现明显漏洞。" />
      <ResultSection title="建议" items={note.review.suggestions} empty="没有额外建议。" />
    </div>
  );
}

export function FeynmanPage() {
  const content = useContent();
  const snapshot = content.snapshot;

  const [searchParams, setSearchParams] = useSearchParams();
  const kpId = searchParams.get('kp') ?? '';
  const kp: KnowledgePointDTO | null = kpId ? snapshot?.kps[kpId] ?? null : null;

  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [review, setReview] = useState<FeynmanReviewResponse | null>(null);
  const [reviewedText, setReviewedText] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<{ message: string; serviceDown: boolean } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notesNonce, setNotesNonce] = useState(0);

  const notes = useAsyncData<FeynmanNotesResponse | null>(
    (signal) => (kpId ? api.getFeynmanNotes(kpId, 20, signal) : Promise.resolve(null)),
    [kpId, notesNonce],
  );

  // 切换知识点：清空当前草稿与批改结果，避免张冠李戴。
  useEffect(() => {
    setText('');
    setReview(null);
    setReviewedText('');
    setReviewError(null);
    setFormError(null);
    setSaveError(null);
  }, [kpId]);

  const appendVoice = useCallback((chunk: string) => {
    setText((prev) => appendSpeechText(prev, chunk));
  }, []);

  const {
    supported: speechSupported,
    listening,
    error: speechError,
    start: startSpeech,
    stop: stopSpeech,
  } = useSpeechRecognition({ lang: 'zh-CN', onFinalTranscript: appendVoice });

  // 切换知识点时停止听写。
  useEffect(() => {
    stopSpeech();
  }, [kpId, stopSpeech]);

  const kps = useMemo(() => Object.values(snapshot?.kps ?? {}), [snapshot]);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredKps = useMemo(() => {
    if (!normalizedQuery) return kps.slice(0, 40);
    return kps
      .filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedQuery) ||
          item.id.toLowerCase().includes(normalizedQuery) ||
          (item.aliases ?? []).some((alias) => alias.toLowerCase().includes(normalizedQuery)),
      )
      .slice(0, 40);
  }, [kps, normalizedQuery]);

  const selectKp = (id: string) => {
    if (id === kpId) return;
    setSearchParams({ kp: id });
  };

  const trimmedText = text.trim();
  const reviewIsStale = review !== null && reviewedText !== trimmedText;

  const handleReview = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!kp || reviewing) return;
    if (!trimmedText) {
      setFormError('请先写下你的讲解，再提交批改。');
      return;
    }
    setFormError(null);
    setReviewError(null);
    setSaveError(null);
    setReviewing(true);
    try {
      const res = await api.reviewFeynman({
        kpId: kp.id,
        kpTitle: kp.title,
        kpSummary: kp.summary ?? '',
        text: trimmedText,
      });
      setReview(res);
      setReviewedText(trimmedText);
    } catch (err) {
      setReviewError(describeReviewError(err));
    } finally {
      setReviewing(false);
    }
  };

  const handleSave = async () => {
    if (!kp || saving || reviewing) return;
    if (!trimmedText) {
      setSaveError('请先写下你的讲解，再保存讲稿。');
      return;
    }
    setSaveError(null);
    setSaving(true);
    try {
      const attachReview = review !== null && reviewedText === trimmedText;
      await api.saveFeynmanNote({
        kpId: kp.id,
        text: trimmedText,
        ...(attachReview && review ? { score: review.score, review } : {}),
      });
      toast('讲稿已保存', 'success');
      setNotesNonce((n) => n + 1);
    } catch {
      setSaveError('保存失败，请稍后重试。');
    } finally {
      setSaving(false);
    }
  };

  const historyItems = notes.data?.items ?? [];

  return (
    <div className={styles.page} data-testid="feynman-page">
      <SectionHeader
        as="h1"
        title="费曼讲解"
        subtitle="把知识点讲给一个外行听：写下或说出你的理解，让 AI 帮你找漏洞。"
      />

      {content.status === 'loading' && !snapshot ? (
        <div aria-hidden="true">
          <Skeleton height={240} />
        </div>
      ) : content.status === 'error' && !snapshot ? (
        <ErrorState
          title="内容加载失败"
          message={content.error ?? '请稍后重试'}
          onRetry={content.reload ?? content.refresh}
        />
      ) : (
        <div className={styles.layout}>
          {/* ---------------- 选 KP ---------------- */}
          <aside className={styles.picker} aria-label="选择知识点">
            <h2 className={styles.pickerTitle}>选择知识点</h2>
            {kps.length === 0 ? (
              <EmptyState
                compact
                title="暂无知识点"
                description="内容库还没有知识点，先去「今日」刷题或稍后再来。"
              />
            ) : (
              <>
                <label className={styles.searchLabel} htmlFor="feynman-kp-search">
                  搜索知识点
                </label>
                <input
                  id="feynman-kp-search"
                  type="search"
                  className={styles.searchInput}
                  placeholder="输入标题或别名，如：存货"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                />
                {filteredKps.length === 0 ? (
                  <EmptyState
                    compact
                    title="没有匹配的知识点"
                    description={`换个关键词试试，或清空搜索（共 ${kps.length} 个知识点）。`}
                    action={
                      <Button size="sm" variant="ghost" onClick={() => setQuery('')}>
                        清空搜索
                      </Button>
                    }
                  />
                ) : (
                  <ul className={styles.kpPickList} data-testid="kp-pick-list">
                    {filteredKps.map((item) => {
                      const active = item.id === kpId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={styles.kpPick}
                            aria-pressed={active}
                            onClick={() => selectKp(item.id)}
                            data-testid={`kp-pick-${item.id}`}
                          >
                            <span className={styles.kpPickTitle}>{item.title}</span>
                            <span className={styles.kpPickSubject}>{subjectLabel(item.subject, snapshot)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className={styles.pickHint}>
                  共 {kps.length} 个知识点
                  {filteredKps.length < kps.length ? `，当前显示 ${filteredKps.length} 个` : ''}
                </p>
              </>
            )}
          </aside>

          {/* ---------------- 讲解工作区 ---------------- */}
          <div className={styles.workspace}>
            {!kpId ? (
              <EmptyState
                title="先选一个知识点"
                description="从左侧列表里挑一个要讲解的知识点，支持搜索标题或别名。"
                icon="book"
                data-testid="feynman-no-kp"
              />
            ) : !kp ? (
              <EmptyState
                title="未找到该知识点"
                description={`知识点「${kpId}」不在当前内容库中，可能已被移除。请重新选择。`}
                action={
                  <Button variant="secondary" onClick={() => setSearchParams({})}>
                    重新选择知识点
                  </Button>
                }
                data-testid="feynman-kp-missing"
              />
            ) : (
              <>
                <Card className={styles.kpCard} flat>
                  <div className={styles.kpCardHead}>
                    <h2 className={styles.kpTitle}>{kp.title}</h2>
                    <Chip tone="neutral">{subjectLabel(kp.subject, snapshot)}</Chip>
                  </div>
                  {kp.summary ? <p className={styles.kpSummary}>{kp.summary}</p> : null}
                  {(kp.aliases ?? []).length > 0 ? (
                    <div className={styles.kpAliases}>
                      {(kp.aliases ?? []).map((alias) => (
                        <Chip key={alias} tone="neutral">
                          {alias}
                        </Chip>
                      ))}
                    </div>
                  ) : null}
                </Card>

                <form className={styles.panel} onSubmit={(e) => void handleReview(e)} noValidate>
                  <div className={styles.panelHead}>
                    <label className={styles.panelTitle} htmlFor="feynman-text">
                      你的讲解
                    </label>
                    <span className={styles.counter} aria-live="polite">
                      {text.length} 字
                    </span>
                  </div>
                  <textarea
                    id="feynman-text"
                    className={styles.textarea}
                    rows={8}
                    placeholder="试着用自己的话把这个知识点讲清楚：它是什么、为什么、怎么用、和哪些概念容易混……"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    aria-invalid={formError ? true : undefined}
                    aria-describedby={formError ? 'feynman-form-error' : undefined}
                    disabled={reviewing}
                  />
                  {formError ? (
                    <p className={styles.fieldError} id="feynman-form-error" role="alert" data-testid="feynman-form-error">
                      {formError}
                    </p>
                  ) : null}

                  <div className={styles.voiceRow}>
                    {speechSupported ? (
                      <>
                        <Button
                          type="button"
                          variant={listening ? 'danger' : 'secondary'}
                          size="sm"
                          onClick={() => (listening ? stopSpeech() : startSpeech())}
                          iconLeft={<Icon name="mic" size={16} />}
                          aria-pressed={listening}
                          data-testid="feynman-mic"
                        >
                          {listening ? '停止听写' : '语音听写'}
                        </Button>
                        <span className={styles.voiceHint} role="status">
                          {listening
                            ? '正在听写（中文），说完一段会自动追加到上方。'
                            : '也可以点「语音听写」用麦克风说，识别结果会追加到讲稿。'}
                        </span>
                      </>
                    ) : (
                      <span className={styles.voiceHint} data-testid="feynman-mic-unsupported">
                        当前浏览器不支持语音听写，请使用文字输入（Chrome / Edge 支持）。
                      </span>
                    )}
                  </div>
                  {speechError ? (
                    <p className={styles.fieldError} role="alert" data-testid="feynman-speech-error">
                      {speechError}
                    </p>
                  ) : null}

                  <div className={styles.actions}>
                    <Button
                      type="submit"
                      variant="primary"
                      loading={reviewing}
                      data-testid="feynman-submit"
                    >
                      提交批改
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={saving}
                      disabled={reviewing}
                      onClick={() => void handleSave()}
                      data-testid="feynman-save"
                    >
                      保存讲稿
                    </Button>
                  </div>
                  {saveError ? (
                    <p className={styles.fieldError} role="alert" data-testid="feynman-save-error">
                      {saveError}
                    </p>
                  ) : null}
                  {reviewError ? (
                    <div className={styles.reviewError} role="alert" data-testid="feynman-review-error">
                      <strong>{reviewError.message}</strong>
                      {reviewError.serviceDown ? (
                        <span>讲稿不会丢：可以先点「保存讲稿」存下来，稍后再回来批改。</span>
                      ) : null}
                    </div>
                  ) : null}
                </form>

                {review ? (
                  <Card className={styles.resultCard} data-testid="feynman-result">
                    <div className={styles.resultHead}>
                      <span className={styles.score} data-testid="feynman-score">
                        {review.score}
                        <small>分</small>
                      </span>
                      <span data-testid="feynman-verdict">
                        <Chip tone={VERDICT_META[review.verdict]?.tone ?? 'neutral'}>
                          {VERDICT_META[review.verdict]?.label ?? review.verdict}
                        </Chip>
                      </span>
                      {review.model ? <span className={styles.model}>批改模型：{review.model}</span> : null}
                    </div>
                    {reviewIsStale ? (
                      <p className={styles.staleHint} role="status">
                        讲稿已修改：当前结果对应上一次提交，重新提交可更新批改；保存时不会附带这次评分。
                      </p>
                    ) : null}
                    <ResultSection title="亮点" items={review.strengths} empty="这次没有评出亮点，别灰心。" />
                    <ResultSection title="漏洞" items={review.gaps} empty="没有发现明显漏洞。" />
                    <ResultSection title="建议" items={review.suggestions} empty="没有额外建议。" />
                  </Card>
                ) : null}

                <section className={styles.history} aria-labelledby="feynman-history-title">
                  <div className={styles.historyHead}>
                    <h2 id="feynman-history-title" className={styles.historyTitle}>
                      历史讲稿
                    </h2>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={notes.reload}
                      disabled={notes.status === 'loading'}
                      iconLeft={<Icon name="refresh" size={14} />}
                    >
                      刷新
                    </Button>
                  </div>
                  {notes.status === 'loading' && !notes.data ? (
                    <div aria-hidden="true" className={styles.notesSkeleton}>
                      <Skeleton height={56} />
                      <Skeleton height={56} />
                    </div>
                  ) : notes.status === 'error' && !notes.data ? (
                    <ErrorState
                      compact
                      title="历史讲稿加载失败"
                      message={notes.error ?? '请稍后重试'}
                      onRetry={notes.reload}
                    />
                  ) : historyItems.length === 0 ? (
                    <EmptyState
                      compact
                      title="还没有保存的讲稿"
                      description="批改完成后点「保存讲稿」，这里会留下你的历史记录。"
                    />
                  ) : (
                    <ul className={styles.notesList} data-testid="feynman-notes">
                      {historyItems.map((note) => (
                        <li key={note.id}>
                          <details className={styles.note} data-testid={`feynman-note-${note.id}`}>
                            <summary className={styles.noteSummary}>
                              <span className={styles.noteTime}>{formatWhen(note.createdAt)}</span>
                              {note.score !== null ? (
                                <span className={styles.noteScore}>{note.score} 分</span>
                              ) : (
                                <span className={styles.noteScore} data-muted="true">
                                  未评分
                                </span>
                              )}
                              <span className={styles.notePreview}>{note.text}</span>
                            </summary>
                            <div className={styles.noteBody}>
                              <p className={styles.noteText}>{note.text}</p>
                              <NoteReview note={note} />
                            </div>
                          </details>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default FeynmanPage;
