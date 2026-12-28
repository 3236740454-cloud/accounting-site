import { useEffect, useMemo, useState } from 'react';
import type { KbDoc, KbIndex, KbSourceEntry, KbSourceKind } from '@accounting/contracts';
import { Button } from '../../components/Button';
import { Chip, Tag } from '../../components/Chip';
import { SectionHeader } from '../../components/SectionHeader';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { useAsyncData } from '../../components/hooks/useAsyncData';
import { loadKbDoc, loadKbIndex } from '../../lib/content';
import type { KbLoadResult } from '../../lib/content';
import styles from './kb.module.css';

const KIND_LABEL: Record<KbSourceKind, string> = {
  syllabus: '考纲',
  law: '法规',
  standard: '准则',
  textbook: '教材',
  guide: '指南',
  exam: '真题',
  article: '文章',
  other: '其他',
};

const TIER_LABEL: Record<1 | 2 | 3, string> = {
  1: '一级来源',
  2: '二级来源',
  3: '三级来源',
};

function shortDate(iso: string | undefined): string {
  if (!iso) return '—';
  return iso.length >= 10 ? iso.slice(0, 10) : iso;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function isKbSourceKind(value: string): value is KbSourceKind {
  return value in KIND_LABEL;
}

/**
 * /kb：「专业」知识库页（docs/08 §5.4）。
 * 显示版本号 + changelog、来源列表（按出版社 / 类型筛选）、文档列表 → 点开原文阅读。
 */
export function KbPage() {
  const indexState = useAsyncData<KbLoadResult<KbIndex>>(() => loadKbIndex(), []);
  const index: KbIndex | null = indexState.data?.data ?? null;

  const [publisher, setPublisher] = useState<string>('all');
  const [kind, setKind] = useState<'all' | KbSourceKind>('all');

  const [docId, setDocId] = useState<string | null>(null);
  const [docNonce, setDocNonce] = useState(0);
  const [docResult, setDocResult] = useState<KbLoadResult<KbDoc> | null>(null);
  const [docLoading, setDocLoading] = useState(false);

  useEffect(() => {
    if (!docId) {
      setDocResult(null);
      setDocLoading(false);
      return;
    }
    let alive = true;
    setDocLoading(true);
    setDocResult(null);
    loadKbDoc(docId)
      .then((res) => {
        if (alive) {
          setDocResult(res);
          setDocLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (alive) {
          setDocResult({
            data: null,
            source: null,
            isStale: false,
            error: err instanceof Error && err.message ? err.message : '文档加载失败',
            revision: null,
          });
          setDocLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [docId, docNonce]);

  const sources = useMemo(() => index?.sources ?? [], [index]);
  const sourceById = useMemo(() => {
    const map: Record<string, KbSourceEntry> = {};
    for (const s of sources) map[s.id] = s;
    return map;
  }, [sources]);
  const publishers = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const s of sources) {
      if (!seen.has(s.publisher)) {
        seen.add(s.publisher);
        list.push(s.publisher);
      }
    }
    return list;
  }, [sources]);
  const kinds = useMemo(() => {
    const seen = new Set<KbSourceKind>();
    const list: KbSourceKind[] = [];
    for (const s of sources) {
      if (!seen.has(s.kind)) {
        seen.add(s.kind);
        list.push(s.kind);
      }
    }
    return list;
  }, [sources]);

  const filteredDocs = useMemo(() => {
    const list = index?.docs ?? [];
    return list.filter((doc) => {
      const src = sourceById[doc.sourceId];
      if (publisher !== 'all' && src?.publisher !== publisher) return false;
      if (kind !== 'all' && src?.kind !== kind) return false;
      return true;
    });
  }, [index, sourceById, publisher, kind]);

  const openDoc = (id: string) => {
    setDocNonce(0);
    setDocId(id);
  };
  const closeDoc = () => {
    setDocId(null);
    setDocResult(null);
  };

  /* ---------- 读取中 ---------- */
  if (!index && indexState.status === 'loading') {
    return (
      <div className={styles.page} data-testid="kb-page">
        <SectionHeader as="h1" title="「专业」知识库" subtitle="CPA 专业阶段来源与原文" />
        <div data-testid="kb-loading" aria-busy="true">
          <Skeleton lines={5} height={24} />
        </div>
      </div>
    );
  }

  /* ---------- 加载失败（无数据） ---------- */
  if (!index) {
    return (
      <div className={styles.page} data-testid="kb-page">
        <SectionHeader as="h1" title="「专业」知识库" subtitle="CPA 专业阶段来源与原文" />
        <ErrorState
          data-testid="kb-error"
          title="知识库加载失败"
          message={indexState.data?.error ?? indexState.error ?? undefined}
          onRetry={indexState.reload}
        />
      </div>
    );
  }

  /* ---------- 文档阅读 ---------- */
  if (docId) {
    const doc: KbDoc | null = docResult?.data ?? null;
    const docSource = doc ? sourceById[doc.sourceId] : undefined;
    const listDoc = index.docs.find((d) => d.docId === docId);
    return (
      <div className={styles.page} data-testid="kb-page">
        <SectionHeader as="h1" title="「专业」知识库" subtitle="CPA 专业阶段来源与原文" />
        <section className={styles.reader} data-testid="kb-reader" aria-label="原文阅读">
          <div className={styles.readerBar}>
            <Button variant="ghost" size="sm" onClick={closeDoc} data-testid="kb-reader-back">
              ← 返回文档列表
            </Button>
          </div>

          {docLoading ? (
            <div data-testid="kb-reader-loading" aria-busy="true">
              <Skeleton lines={6} height={22} />
            </div>
          ) : doc ? (
            <>
              <header className={styles.readerHead}>
                <h2 className={styles.readerTitle} data-testid="kb-reader-title">
                  {doc.title}
                </h2>
                <div className={styles.readerMeta} data-testid="kb-reader-source">
                  {docSource ? (
                    <>
                      <Tag tone="accent">{KIND_LABEL[docSource.kind]}</Tag>
                      <span>{docSource.title}</span>
                      <span aria-hidden="true">·</span>
                      <span>{docSource.publisher}</span>
                      <span aria-hidden="true">·</span>
                      <span>{TIER_LABEL[docSource.tier]}</span>
                    </>
                  ) : (
                    <span>来源：{doc.sourceId}</span>
                  )}
                </div>
                <dl className={styles.readerFacts}>
                  <div>
                    <dt>原文地址</dt>
                    <dd>
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noreferrer"
                        className={styles.extLink}
                        data-testid="kb-reader-url"
                      >
                        {doc.url}
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt>抓取时间</dt>
                    <dd data-testid="kb-reader-fetched">{shortDate(doc.fetchedAt)}</dd>
                  </div>
                  {docSource?.accessedAt ? (
                    <div>
                      <dt>访问时间</dt>
                      <dd>{shortDate(docSource.accessedAt)}</dd>
                    </div>
                  ) : null}
                  {docSource?.licenseNote ? (
                    <div>
                      <dt>版权说明</dt>
                      <dd>{docSource.licenseNote}</dd>
                    </div>
                  ) : null}
                  {listDoc ? (
                    <div>
                      <dt>快照大小</dt>
                      <dd>{formatBytes(listDoc.bytes)}</dd>
                    </div>
                  ) : null}
                </dl>
              </header>

              {doc.sections.length > 0 ? (
                <>
                  <nav className={styles.sectionNav} aria-label="章节锚点">
                    {doc.sections.map((sec, i) => (
                      <a key={`${sec.anchor}-${i}`} href={`#kb-sec-${sec.anchor}`} className={styles.sectionNavLink}>
                        {sec.heading || `§${i + 1}`}
                      </a>
                    ))}
                  </nav>
                  <div className={styles.docBody} data-testid="kb-doc-sections">
                    {doc.sections.map((sec, i) => (
                      <section
                        key={`${sec.anchor}-${i}`}
                        id={`kb-sec-${sec.anchor}`}
                        className={styles.docSection}
                        data-testid={`kb-section-${sec.anchor || i}`}
                      >
                        {sec.heading ? <h3 className={styles.docSectionTitle}>{sec.heading}</h3> : null}
                        <p className={styles.docSectionText}>{sec.text}</p>
                      </section>
                    ))}
                  </div>
                </>
              ) : (
                <p className={styles.docPlainText} data-testid="kb-doc-text">
                  {doc.text}
                </p>
              )}
            </>
          ) : (
            <ErrorState
              data-testid="kb-reader-error"
              title="文档加载失败"
              message={docResult?.error ?? undefined}
              onRetry={() => setDocNonce((n) => n + 1)}
            />
          )}
        </section>
      </div>
    );
  }

  /* ---------- 索引视图 ---------- */
  const emptyKb = index.sources.length === 0 && index.docs.length === 0;

  return (
    <div className={styles.page} data-testid="kb-page">
      <SectionHeader
        as="h1"
        title="「专业」知识库"
        subtitle={`CPA 专业阶段来源与原文 · 生成于 ${shortDate(index.generatedAt)}`}
        action={
          <span className={styles.versionBadge} data-testid="kb-version">
            版本 v{index.version}
          </span>
        }
      />

      {indexState.data?.isStale || indexState.data?.error ? (
        <p className={styles.staleNotice} role="status" data-testid="kb-stale-notice">
          {indexState.data?.error ?? '网络不可用，已显示本地缓存。'}
        </p>
      ) : null}

      {emptyKb ? (
        <EmptyState
          data-testid="kb-empty"
          title="知识库暂无内容"
          description="「专业」知识库编译完成后会出现在这里。"
          icon="library"
        />
      ) : (
        <>
          {/* 筛选 */}
          <section className={styles.filters} aria-label="来源筛选">
            <div className={styles.filterRow}>
              <span className={styles.filterLabel}>出版社</span>
              <div className={styles.filterChips}>
                <Chip
                  active={publisher === 'all'}
                  onClick={() => setPublisher('all')}
                  aria-label="出版社：全部"
                >
                  全部
                </Chip>
                {publishers.map((p) => (
                  <Chip
                    key={p}
                    active={publisher === p}
                    onClick={() => setPublisher(p)}
                    aria-label={`出版社：${p}`}
                  >
                    {p}
                  </Chip>
                ))}
              </div>
            </div>
            <div className={styles.filterRow}>
              <span className={styles.filterLabel}>类型</span>
              <div className={styles.filterChips}>
                <Chip active={kind === 'all'} onClick={() => setKind('all')} aria-label="类型：全部">
                  全部
                </Chip>
                {kinds.map((k) => (
                  <Chip
                    key={k}
                    active={kind === k}
                    onClick={() => setKind(k)}
                    aria-label={`类型：${KIND_LABEL[k]}`}
                  >
                    {KIND_LABEL[k]}
                  </Chip>
                ))}
              </div>
            </div>
          </section>

          {/* 来源列表 */}
          <section className={styles.section} aria-label="来源列表">
            <h2 className={styles.sectionTitle}>
              来源 <span className={styles.sectionCount}>{index.sources.length}</span>
            </h2>
            {index.sources.length === 0 ? (
              <p className={styles.mutedText} data-testid="kb-sources-empty">
                暂无来源。
              </p>
            ) : (
              <ul className={styles.sourceList} data-testid="kb-source-list">
                {index.sources.map((s) => (
                  <li key={s.id} className={styles.sourceCard} data-testid={`kb-source-${s.id}`}>
                    <div className={styles.sourceHead}>
                      <Tag tone="accent">{KIND_LABEL[s.kind]}</Tag>
                      <span className={styles.sourceTitle}>{s.title}</span>
                      <Tag tone="neutral">{TIER_LABEL[s.tier]}</Tag>
                    </div>
                    <div className={styles.sourceMeta}>
                      <span>{s.publisher}</span>
                      {s.edition ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{s.edition}</span>
                        </>
                      ) : null}
                      {s.publishedAt ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{shortDate(s.publishedAt)}</span>
                        </>
                      ) : null}
                    </div>
                    {s.licenseNote ? <p className={styles.sourceLicense}>{s.licenseNote}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 文档列表 */}
          <section className={styles.section} aria-label="文档列表">
            <h2 className={styles.sectionTitle}>
              文档 <span className={styles.sectionCount}>{filteredDocs.length}</span>
            </h2>
            {filteredDocs.length === 0 ? (
              <EmptyState
                data-testid="kb-empty-docs"
                title="没有符合条件的文档"
                description="换个出版社或类型筛选试试。"
                icon="search"
                compact
              />
            ) : (
              <ul className={styles.docList} data-testid="kb-doc-list">
                {filteredDocs.map((doc) => {
                  const src = sourceById[doc.sourceId];
                  return (
                    <li key={doc.docId}>
                      <button
                        type="button"
                        className={styles.docItem}
                        data-testid={`kb-doc-${doc.docId}`}
                        onClick={() => openDoc(doc.docId)}
                      >
                        <span className={styles.docTitle}>{doc.title}</span>
                        <span className={styles.docMeta}>
                          {src ? `${src.publisher} · ${KIND_LABEL[src.kind]}` : doc.sourceId}
                          <span aria-hidden="true"> · </span>
                          {formatBytes(doc.bytes)}
                          <span aria-hidden="true"> · </span>
                          阅读原文 →
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 版本记录 */}
          <section className={styles.section} aria-label="版本记录">
            <h2 className={styles.sectionTitle}>版本记录</h2>
            {index.changelog.length === 0 ? (
              <p className={styles.mutedText} data-testid="kb-changelog-empty">
                暂无版本记录。
              </p>
            ) : (
              <ol className={styles.changelog} data-testid="kb-changelog">
                {index.changelog.map((entry) => (
                  <li key={entry.version} className={styles.logItem} data-testid={`kb-changelog-${entry.version}`}>
                    <div className={styles.logHead}>
                      <span className={styles.logVersion}>v{entry.version}</span>
                      <span className={styles.logDate}>{shortDate(entry.date)}</span>
                    </div>
                    <p className={styles.logSummary}>{entry.summary}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** 供测试/外部类型引用：判断字符串是否是合法的来源类型。 */
export { isKbSourceKind };

export default KbPage;
