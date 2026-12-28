import type { ReactNode } from 'react';
import styles from './SectionHeader.module.css';

export interface SectionHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  /** 标题级别：页面主标题 h1 / 区块 h2 / 子区块 h3。 */
  as?: 'h1' | 'h2' | 'h3';
  size?: 'sm' | 'md';
  id?: string;
  className?: string;
}

/** 区块标题：标题 + 可选说明 + 可选右侧动作。 */
export function SectionHeader({ title, subtitle, action, as = 'h2', size = 'md', id, className }: SectionHeaderProps) {
  const Heading = as;
  return (
    <div className={[styles.header, size === 'sm' ? styles.sm : '', className ?? ''].filter(Boolean).join(' ')}>
      <div className={styles.text}>
        <Heading className={styles.title} id={id}>
          {title}
        </Heading>
        {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
      </div>
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
