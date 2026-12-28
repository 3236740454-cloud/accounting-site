import type { ReactNode } from 'react';
import type { ContentBlock } from '@accounting/contracts';
import styles from './Blocks.module.css';

const CALLOUT_LABEL: Record<string, string> = {
  warn: '注意',
  tip: '提示',
  trap: '易错',
};
const CALLOUT_CLASS: Record<string, string> = {
  warn: styles.calloutWarn,
  tip: styles.calloutTip,
  trap: styles.calloutTrap,
};

function renderBlock(block: ContentBlock, index: number): ReactNode {
  switch (block.kind) {
    case 'text':
      return (
        <div className={styles.block} data-block="text" key={index}>
          <p className={styles.text}>{block.text}</p>
        </div>
      );
    case 'formula':
      return (
        <div className={styles.block} data-block="formula" key={index}>
          <div className={styles.formula}>
            <code className={styles.formulaCode} data-testid="formula-latex">
              {block.latex}
            </code>
            {block.text ? (
              <p className={styles.formulaText} data-testid="formula-text">
                {block.text}
              </p>
            ) : null}
            <span className={styles.formulaNote}>公式以纯文本源码显示（降级渲染）</span>
          </div>
        </div>
      );
    case 'table': {
      const headers = block.headers ?? [];
      const rows = block.rows ?? [];
      return (
        <div className={styles.block} data-block="table" key={index}>
          <div
            className={styles.tableWrap}
            tabIndex={0}
            role="region"
            aria-label="表格（可横向滚动）"
            data-testid="block-table-wrap"
          >
            <table className={styles.table}>
              {headers.length > 0 ? (
                <thead>
                  <tr>
                    {headers.map((h, i) => (
                      <th key={i} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
              ) : null}
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }
    case 'callout':
      return (
        <div className={styles.block} data-block="callout" data-tone={block.tone} key={index}>
          <div className={[styles.callout, CALLOUT_CLASS[block.tone] ?? ''].filter(Boolean).join(' ')} role="note">
            <span className={styles.calloutLabel}>{CALLOUT_LABEL[block.tone] ?? block.tone}</span>
            <p className={styles.calloutText}>{block.text}</p>
          </div>
        </div>
      );
    case 'case':
      return (
        <div className={styles.block} data-block="case" key={index}>
          <section className={styles.case} aria-label={block.title || '案例'}>
            <h4 className={styles.caseTitle}>{block.title}</h4>
            <p className={styles.caseText}>{block.text}</p>
            {block.anchor ? <span className={styles.caseAnchor}>{block.anchor}</span> : null}
          </section>
        </div>
      );
    default:
      return null;
  }
}

export interface BlocksRendererProps {
  blocks: ContentBlock[] | null | undefined;
  emptyText?: string;
  className?: string;
  'data-testid'?: string;
}

/** 知识点 blocks 五类块渲染器：text / formula（纯文本降级）/ table / callout / case。 */
export function BlocksRenderer({
  blocks,
  emptyText = '暂无正文内容',
  className,
  'data-testid': testId,
}: BlocksRendererProps) {
  if (!blocks || blocks.length === 0) {
    return (
      <p className={styles.empty} data-testid={testId ?? 'blocks'} data-empty="true">
        {emptyText}
      </p>
    );
  }
  return (
    <div className={[styles.blocks, className ?? ''].filter(Boolean).join(' ')} data-testid={testId ?? 'blocks'}>
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

export interface BlockRendererProps {
  block: ContentBlock;
}

/** 单块渲染（设计系统页/用例场景）。 */
export function BlockRenderer({ block }: BlockRendererProps) {
  return <>{renderBlock(block, 0)}</>;
}
