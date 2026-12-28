import type { ContentStateLike } from '../types';
import type { ComprehensiveData } from '../useComprehensiveData';

/** 所有 tab 共用的 props：内容状态（useContent / mock）+ 6 个接口聚合结果。 */
export interface TabProps {
  content: ContentStateLike;
  data: ComprehensiveData;
}
