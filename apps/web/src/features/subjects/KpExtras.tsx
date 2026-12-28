import { Link } from 'react-router-dom';
import type {
  ExamVariant,
  KnowledgePointDTO,
  KpRelation,
} from '@accounting/contracts';
import { Tag } from '../../components/Chip';
import { linkViewForTarget, type AccountingTrackView } from './trackView';
import styles from './subject.module.css';

const VARIANT_KIND_LABEL: Record<ExamVariant['kind'], string> = {
  concept: '概念',
  calc: '计算',
  entry: '分录',
  judgment: '判断',
  case: '案例',
  other: '其他',
};

const FREQUENCY_LABEL: Record<NonNullable<ExamVariant['frequency']>, string> = {
  high: '高频',
  mid: '中频',
  low: '低频',
};

const RELATION_LABEL: Record<KpRelation['type'], string> = {
  prereq: '前置',
  next: '后续',
  contrast: '对比',
  confuse: '易混',
  apply: '应用',
};

export interface KpExtrasProps {
  kp: KnowledgePointDTO;
  /** 全部知识点（用于把 relations.target 解析成可跳转的 KP 标题与学科路由）。 */
  kps: Record<string, KnowledgePointDTO>;
  /** 会计学三视图（基础会计学 / CPA 会计 / 综合全集）：关系链接指向不可见 KP 时切换视图。 */
  view?: AccountingTrackView;
}

/**
 * 学科页 KP 详情的新字段（v2，docs/08 §5.5）：
 * aliases（小标签）、examVariants（kind 标签 + title + prompt + traps + frequency）、
 * examples（例子卡）、quotes（原文摘录带 sourceId/locator）、relations（可点击跳转 KP）。
 * 旧内容（v2 字段全空）时不渲染任何节点。
 */
export function KpExtras({ kp, kps, view }: KpExtrasProps) {
  const aliases = Array.isArray(kp.aliases) ? kp.aliases : [];
  const examVariants = Array.isArray(kp.examVariants) ? kp.examVariants : [];
  const examples = Array.isArray(kp.examples) ? kp.examples : [];
  const quotes = Array.isArray(kp.quotes) ? kp.quotes : [];
  const relations = Array.isArray(kp.relations) ? kp.relations : [];

  if (
    aliases.length === 0 &&
    examVariants.length === 0 &&
    examples.length === 0 &&
    quotes.length === 0 &&
    relations.length === 0
  ) {
    return null;
  }

  return (
    <div className={styles.kpExtras} data-testid={`kp-extras-${kp.id}`}>
      {aliases.length > 0 ? (
        <section className={styles.kpExtraSection} aria-label="别名">
          <h3 className={styles.kpExtraTitle}>别名</h3>
          <div className={styles.kpTags} data-testid={`kp-aliases-${kp.id}`}>
            {aliases.map((alias) => (
              <Tag key={alias} tone="neutral">
                {alias}
              </Tag>
            ))}
          </div>
        </section>
      ) : null}

      {examVariants.length > 0 ? (
        <section className={styles.kpExtraSection} aria-label="考法变种">
          <h3 className={styles.kpExtraTitle}>
            考法变种 <span className={styles.kpExtraCount}>{examVariants.length}</span>
          </h3>
          <ul className={styles.extraList} data-testid={`kp-exam-variants-${kp.id}`}>
            {examVariants.map((v) => (
              <li key={v.id} className={styles.extraCard} data-testid={`kp-exam-variant-${kp.id}-${v.id}`}>
                <div className={styles.extraHead}>
                  <span className={styles.kindTag}>{VARIANT_KIND_LABEL[v.kind] ?? v.kind}</span>
                  <span className={styles.extraName}>{v.title}</span>
                  {v.frequency ? (
                    <span className={styles.freqTag} data-testid={`kp-variant-frequency-${kp.id}-${v.id}`}>
                      {FREQUENCY_LABEL[v.frequency] ?? v.frequency}
                    </span>
                  ) : null}
                </div>
                {v.prompt ? (
                  <p className={styles.extraText}>
                    <span className={styles.extraLabel}>典型设问：</span>
                    {v.prompt}
                  </p>
                ) : null}
                {v.traps ? (
                  <p className={styles.extraText}>
                    <span className={styles.extraLabel}>易错陷阱：</span>
                    {v.traps}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {examples.length > 0 ? (
        <section className={styles.kpExtraSection} aria-label="现实例子">
          <h3 className={styles.kpExtraTitle}>例子</h3>
          <div className={styles.extraList} data-testid={`kp-examples-${kp.id}`}>
            {examples.map((ex, i) => (
              <article key={i} className={styles.extraCard} data-testid={`kp-example-${kp.id}-${i}`}>
                <h4 className={styles.extraName}>{ex.title}</h4>
                <p className={styles.extraText}>{ex.text}</p>
                {ex.sourceId ? <span className={styles.extraSource}>来源：{ex.sourceId}</span> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {quotes.length > 0 ? (
        <section className={styles.kpExtraSection} aria-label="原文摘录">
          <h3 className={styles.kpExtraTitle}>原文摘录</h3>
          <ul className={styles.extraList} data-testid={`kp-quotes-${kp.id}`}>
            {quotes.map((qt, i) => (
              <li key={i} className={styles.quoteCard} data-testid={`kp-quote-${kp.id}-${i}`}>
                <blockquote className={styles.quoteText}>{qt.text}</blockquote>
                <footer className={styles.quoteMeta}>
                  <span data-testid={`kp-quote-source-${kp.id}-${i}`}>{qt.sourceId}</span>
                  <span aria-hidden="true"> · </span>
                  <span data-testid={`kp-quote-locator-${kp.id}-${i}`}>{qt.locator}</span>
                </footer>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {relations.length > 0 ? (
        <section className={styles.kpExtraSection} aria-label="关联知识点">
          <h3 className={styles.kpExtraTitle}>关联知识点</h3>
          <ul className={styles.extraList} data-testid={`kp-relations-${kp.id}`}>
            {relations.map((rel, i) => {
              const target = kps?.[rel.target];
              const targetView =
                target && target.subject === 'accounting' && view ? linkViewForTarget(view, target) : null;
              const viewQuery = targetView ? `view=${targetView}&` : '';
              return (
                <li
                  key={`${rel.type}-${rel.target}-${i}`}
                  className={styles.relationRow}
                  data-testid={`kp-relation-${kp.id}-${i}`}
                >
                  <span className={styles.kindTag}>{RELATION_LABEL[rel.type] ?? rel.type}</span>
                  {target ? (
                    <Link
                      to={`/subjects/${encodeURIComponent(target.subject)}?${viewQuery}kp=${encodeURIComponent(target.id)}#chapter-${encodeURIComponent(target.chapterId)}`}
                      className={styles.relationLink}
                      data-testid={`kp-relation-link-${kp.id}-${i}`}
                    >
                      {target.title}
                    </Link>
                  ) : (
                    <span className={styles.relationMissing} data-testid={`kp-relation-missing-${kp.id}-${i}`}>
                      {rel.target}（内容暂未收录）
                    </span>
                  )}
                  {rel.note ? <span className={styles.extraText}>— {rel.note}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export default KpExtras;
