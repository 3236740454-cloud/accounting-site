/**
 * /insights 图表组件（T16）：纯 SVG 自绘、无第三方图表库、颜色只用 CSS 变量。
 *
 * - ForgettingCurveChart：遗忘曲线（坐标轴、网格、面积 + 折线 + 点、今日线、标记线、高亮日）
 * - RelationGraph：知识点关联图谱（按学科分组的确定性环布局；learned / retrievability 高亮；onSelect）
 */
export { ForgettingCurveChart } from './ForgettingCurveChart';
export type { CurvePoint, CurveMark, ForgettingCurveChartProps } from './ForgettingCurveChart';
export {
  clampRetention,
  normalizeCurveSeries,
  buildDayTicks,
  retentionAtDay,
} from './ForgettingCurveChart';

export { RelationGraph } from './RelationGraph';
export type {
  GraphNode,
  GraphEdge,
  RelationGraphProps,
  RelationGraphLayout,
  RelationNodeLayout,
  RelationGroupLayout,
  EdgeTypeKey,
  EdgeTypeMeta,
} from './RelationGraph';
export {
  EDGE_TYPE_ORDER,
  EDGE_TYPE_META,
  edgeTypeKey,
  truncateGraphText,
  layoutRelationGraph,
} from './RelationGraph';

export { CHART_MIN_WIDTH, CHART_MAX_WIDTH, useChartWidth } from './useChartWidth';
