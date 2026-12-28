import type {
  KnowledgePointDTO,
  Manifest,
  QuestionDTO,
  SubjectIndex,
  SubjectInfo,
  SynonymsFile,
} from '@accounting/contracts';

/** 内容仓库根地址（manifest.json 所在目录）；由 VITE_CONTENT_BASE_URL 注入（01 I-07）。 */
export const CONTENT_BASE_URL: string = import.meta.env.VITE_CONTENT_BASE_URL ?? '';

export interface ContentSnapshot {
  manifest: Manifest;
  subjects: SubjectInfo[];
  /** subjectId → 学科索引（章节与 kpIds） */
  indexes: Record<string, SubjectIndex>;
  kps: Record<string, KnowledgePointDTO>;
  questions: Record<string, QuestionDTO>;
  synonyms: SynonymsFile;
}

export type ContentStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ContentState {
  status: ContentStatus;
  snapshot: ContentSnapshot | null;
  error: string | null;
  /** manifest revision 与本地缓存不一致时为 true。 */
  isStale: boolean;
  refresh: () => void;
}

/**
 * 内容加载器签名（T06 由 left-nav 实现）：
 * 先取 manifest.json 比对 revision，变化时拉取 subjects/index/kp/questions/synonyms 并缓存；
 * 符合 01 I-07 与 05 §7，失败时回退本地缓存并提示。
 */
export function useContent(): ContentState {
  throw new Error('useContent 尚未实现：由 left-nav 在 T06 接入内容加载器');
}
