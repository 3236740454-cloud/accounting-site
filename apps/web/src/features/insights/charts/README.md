# insights/charts — 遗忘曲线 & 知识点关联图谱

T16 交付（08 §5.6）。两个组件都是**纯 SVG React 组件**：不依赖任何图表库、不新增依赖、不发起请求、不读全局状态；颜色只使用 `tokens.css` 的 CSS 变量（`var(--c-*)`），自动适配四套主题。目录内另含单测 `__tests__/charts.test.tsx`。

```ts
import { ForgettingCurveChart, RelationGraph } from './charts';
import type {
  CurvePoint,
  CurveMark,
  ForgettingCurveChartProps,
  GraphNode,
  GraphEdge,
  RelationGraphProps,
} from './charts';
```

> 路径：本目录 `apps/web/src/features/insights/charts/index.ts`。`/insights` 页面在 `apps/web/src/features/insights/` 下时，`./charts` 即指向本目录。

---

## ForgettingCurveChart

```ts
interface CurvePoint { day: number; retention: number }   // day = 距今天数（0 = 今天），retention = 保持率 0..1
interface CurveMark { day: number; kind: string }          // 竖直标记：kind 原样显示，例如 'review' / 'exam'
```

| prop | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `series` | `CurvePoint[]` | 必填 | 数据点。内部过滤非有限值、`day = max(0, day)`、`retention` clamp 到 `0..1`、按 `day` 升序；同一天重复时保留后者。**空数组 → 空态**（`data-testid="forgetting-empty"`，不渲染 SVG）。 |
| `marks` | `CurveMark[]` | — | 竖直标记线：今日线（`day=0`）、7 天 / 30 天刻度线等。同一天的多个 `kind` 合并显示为 `7 天 · review / exam`。 |
| `highlightDays` | `number[]` | — | 高亮日期（如答错日）：竖线 + 高亮圆点（`--c-danger`）；即使该天没有数据点也会按相邻点线性插值（或两端夹取）定位圆点。 |
| `height` | `number` | `260` | viewBox 高度（px），clamp 到 `160..480`。 |
| `ariaLabel` | `string` | 自动生成 | 无障碍名称（`role="img"` 的 `aria-label`，同时作为 `<title>`）。默认包含数据点数、首尾保持率与高亮天数。 |
| `showLegend` | `boolean` | `true` | 是否显示图例（`forgetting-legend`）。 |
| `emptyText` | `string` | `暂无遗忘曲线数据` | 空态标题。 |

**绘制内容**：横轴 `0..maxDay` 天（`maxDay = max(30, 最大数据 day, 最大 mark day)`，≤30 天固定刻度 `0/7/14/21/30`，>30 天每 7 天一个刻度并补上最大值）；纵轴保持率 `0%..100%`（0/25/50/75/100 网格线）；面积（accent 8% 透明）+ 折线 + 数据点；`x=0` 的「今日线」（accent 虚线，若已有 `day=0` 的 mark 则不再重复画「今日」标签）；`marks` 竖线 + 防重叠标签（贴左/贴右自动改 `textAnchor`）；`highlightDays` 竖线 + 圆点。

**可测的纯函数**（同样从 `index.ts` 导出）：

```ts
clampRetention(value: number): number                         // 非有限 → 0；clamp 0..1
normalizeCurveSeries(series: readonly CurvePoint[]): CurvePoint[]
buildDayTicks(maxDay: number): number[]
retentionAtDay(series: readonly CurvePoint[], day: number): number | null
```

---

## RelationGraph

```ts
interface GraphNode {
  kpId: string;
  title: string;
  subject: string;
  learned?: boolean;            // 默认 false（未学）
  retrievability?: number;      // 可提取性 R，0..1；缺省/非有限值不画外环
}
interface GraphEdge {
  from: string;                 // 起点 kpId
  to: string;                   // 终点 kpId（不存在的端点 / 自环 / 重复边会被忽略）
  type: string;                 // 'prerequisite' | 'related' | 'confusable' | 'other'；未知类型归入 'other'
}
```

| prop | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `nodes` | `GraphNode[]` | 必填 | 知识点节点。按 `kpId` 去重（保留先出现者）。**空数组 → 空态**（`data-testid="relation-empty"`，不渲染 SVG）。 |
| `edges` | `GraphEdge[]` | 必填 | 关联边；端点不在 `nodes` 中、自环、重复（同 from/to/type）会被忽略，不参与统计与绘制。 |
| `onSelect` | `(kpId: string) => void` | — | 点击节点或键盘 Enter / Space 时回调。 |
| `height` | `number` | `420` | viewBox 高度（px），clamp 到 `260..720`。 |
| `selectedKpId` | `string \| null` | 非受控 | 受控选中节点。传入时由父组件决定选中；不传时组件内部维护选中（点击即高亮并触发 `onSelect`）。 |
| `ariaLabel` | `string` | `知识点关联图谱` | SVG 的 `role="group"` 无障碍名称（节点本身是 `role="button"`，各自带 `aria-label`）。 |
| `showLegend` | `boolean` | `true` | 是否显示图例（`relation-legend`）。 |
| `emptyText` | `string` | `暂无关联图谱数据` | 空态标题。 |

**确定性布局**（`layoutRelationGraph(nodes, width, height)`，无随机、无迭代，渲染结果只取决于输入）：

1. 过滤空 `kpId`、按 `kpId` 去重；按 `subject` 分组（空学科归入 `未分组`），**组名按字符序排序**（与输入顺序无关），组内节点**按 `kpId` 字符序排序**；
2. 组数 > 1 时，组中心均匀排在一个圆环上（第 0 组在正上方 `-π/2`）；只有 1 组时居中；
3. 组内节点排在各自的小圆环上（1 个节点就在组中心）；
4. 节点半径 `r = clamp(14 - max(0, 组内最大节点数 - 6) * 0.8, 6, 14)`，窄屏（viewBox 宽 < 420）再乘 0.9；`groupRing` 随节点外扩自动收缩到 0，保证不出界。

**节点视觉**：

- 已学：实心 `var(--c-success)`；未学：`var(--c-surface-2)` 填充 + `var(--c-border-strong)` 描边；选中：`var(--c-accent)` 描边加粗 + 外圈虚环 + 中心点；键盘焦点：`var(--c-focus)` 虚线环（`relation-focus-<kpId>`）。
- `retrievability`（有值时）：外环颜色 ≥0.7 `var(--c-success)`、≥0.4 `var(--c-warn)`、其余 `var(--c-danger)`，不透明度 `0.25 + 0.75*R`，环弧长按 `R` 截断（`R=1` 时整环）。**注意：`R` 只是外环，不改变节点「已学/未学」的底色，便于同时表达两种状态。**
- 标签：节点数 ≤18 时全部显示（截断 8 字符），超过 18 个时只显示选中 / hover / 聚焦节点的标签；学科分组标签始终显示（截断 10 字符，附节点数）。

**边**：`prerequisite` 先修 `var(--c-info)` 实线；`related` 关联 `var(--c-text-muted)` 虚线 `5 4`；`confusable` 易混 `var(--c-warn)` 点线 `2 3`；`other` 其它 `var(--c-border-strong)` 点线 `1 3`。边带同色箭头 marker（`<defs>` 内 `id` 用 `useId` 消歧）。默认 `stroke-opacity: 0.8`。

**交互**：

- `hover` 某个节点（或它正被键盘聚焦 / 已选中）：该节点与直接邻居保持不透明、其它节点 `opacity 0.35`；与该节点相连的边 `stroke-opacity 1`、加粗到 2，其余边 `0.15`。移出后恢复。
- 点击：`onSelect(kpId)`；非受控模式下同时切换内部选中态（`aria-pressed` + `data-selected`）。
- 键盘（roving tabindex：整张图只有一个节点 `tabIndex=0`，默认是选中节点，否则是布局顺序的第一个）：
  - `Tab` 进入节点，`ArrowRight` / `ArrowDown` 下一个，`ArrowLeft` / `ArrowUp` 上一个（循环），`Home` / `End` 首尾；
  - `Enter` / `Space` 选中并触发 `onSelect`。

**可测的纯函数 / 常量**：`layoutRelationGraph`、`truncateGraphText`、`edgeTypeKey`、`EDGE_TYPE_ORDER`、`EDGE_TYPE_META`。

**导出类型**：`RelationGraphProps`、`RelationGraphLayout`（`{ width, height, nodes: RelationNodeLayout[], groups: RelationGroupLayout[] }`）、`RelationNodeLayout`（`{ kpId, x, y, r, groupIndex }`）、`RelationGroupLayout`（`{ subject, x, y, count }`）、`EdgeTypeKey`、`EdgeTypeMeta`。

---

## 响应式与颜色

- **宽度自适应**：`useChartWidth` 用 `ResizeObserver` 量父容器 `clientWidth`，clamp 到 `280..640` 作为 SVG `viewBox` 宽度（`height` 固定为 prop），`svg { width: 100%; height: auto }` + `preserveAspectRatio="xMidYMid meet"`。手机上 viewBox 变窄 → 文字/节点不会被整体缩小，仍可读可点。jsdom / 无 `ResizeObserver` 时固定返回 640，测试完全确定。
- **最小宽度**：图表外容器 `min-width: 0`，父级 flex/grid 请给它 `min-width: 0; width: 100%`。
- **触控目标**：每个节点有 `r = max(节点半径 + 6, 16)` 的透明命中圆（直径 ≥32px），手机上也好点。
- **颜色 token 使用**：`--c-surface`、`--c-surface-2`、`--c-border`、`--c-border-strong`、`--c-text`、`--c-text-muted`、`--c-accent`、`--c-accent-contrast`、`--c-success`、`--c-warn`、`--c-danger`、`--c-info`、`--c-focus`。**没有任何硬编码颜色**（单测会扫描 SVG 所有元素的 `fill` / `stroke`）。
- **reduced motion**：组件本身没有动画；`charts.module.css` 内含 `@media (prefers-reduced-motion: reduce)` 兜底关闭过渡。

## 测试钩子（data-testid）

**ForgettingCurveChart**：`forgetting-curve`（svg）、`forgetting-empty`、`forgetting-legend`、`curve-grid-x-<tick>`、`curve-grid-y-<pct>`、`curve-axis`、`curve-area`、`curve-line`、`today-line`、`today-label`、`curve-mark-<day>`、`curve-mark-label-<day>`、`curve-point-<day>`、`curve-highlight-<day>`。

**RelationGraph**：`relation-graph`（svg）、`relation-empty`、`relation-summary`、`relation-legend`、`relation-node-<kpId>`（`data-learned` / `data-retrievability` / `data-selected` / `aria-pressed`）、`relation-ring-<kpId>`、`relation-focus-<kpId>`、`relation-selected-<kpId>`、`relation-label-<kpId>`、`relation-edge-<from>-<to>-<typeKey>`（`data-edge-type`）、`relation-group-<subject>`。

## 接线示例

```tsx
<ForgettingCurveChart
  series={forgetting.map((p) => ({ day: p.day, retention: p.retention }))}
  marks={[{ day: 0, kind: 'today' }, { day: 7, kind: 'review' }]}
  highlightDays={wrongDays}
  height={280}
  ariaLabel="知识点「存货」的遗忘曲线"
/>
```

```tsx
const [selected, setSelected] = useState<string | null>(null);
<RelationGraph
  nodes={nodes.map((n) => ({
    kpId: n.kpId,
    title: n.title,
    subject: n.subjectName,
    learned: n.learned,
    retrievability: n.retrievability ?? undefined,
  }))}
  edges={relations.map((r) => ({ from: r.fromKpId, to: r.toKpId, type: r.type }))}
  selectedKpId={selected}
  onSelect={setSelected}
  height={420}
/>
```

> 空数据时直接传 `[]` 即可看到空态；不需要在父组件里再判断一次。
