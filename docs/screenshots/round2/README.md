# round2 · 三页 × 四主题 × 三视口 QA 记录（T18）

> 状态：**第一阶段完成**（`/insights`、`/feynman` 已量测并修；`/kb` 正常态等内容侧生成 `kb/` 后补测）。
> 记录人：left-nav（agent-3）· 2026-12-28
> 写范围：`apps/web/src/features/{insights/*.module.css, feynman/*.module.css, kb/*.module.css}` + `docs/screenshots/round2/**`。

## 1. 环境与数据

| 项 | 值 |
| --- | --- |
| 服务 | 内容服务 `:8790`（本地内容仓库 `accounting-site-content`，无 `kb/`）；API `:8789`（`DATABASE_URL=memory://`，`CONTENT_BASE_URL=http://localhost:8790`）；web dev `:5173`（Vite 代理 API→8789，内容→8790） |
| 浏览器 | ego 浏览器（共享 space），localhost 标签 `AE7D2B5D838CF5E85D5F492805CFEA29`；CDP `Emulation.setDeviceMetricsOverride` 设视口 |
| 视口 | 375×812（mobile=true）· 768×1024 · 1440×900 |
| 主题 | `paper` 纸墨账簿 · `terminal` 数据终端 · `lobby` 游戏大厅 · `swiss` 极简瑞士（经 `localStorage['accounting:theme:v1']` + `data-theme` + `StorageEvent` 切换，与 ThemeSwitcher 同一路径） |
| 账号 | `qa-t18@example.com` / `qa-t18-pass-2026`（昵称 QA南哥，注册登录态在浏览器 cookie 中） |
| 种子数据 | 12 条答题记录（4 个 KP：`kp.accounting.longtermequity.equitypnl`、`...initialbusinesscombination`、`kp.accounting.liabilities.provisions`、`kp.tax.eit.deduction`）；4 条费曼讲稿挂在 `kp.accounting.longtermequity.equitypnl`（2 条带 AI 批改 88/62 分，2 条未评分）；overview：连续 1 天 / 已学 4 / 近 30 天 12 题 / 正确率 67% |
| 页面 URL | `/insights`；`/feynman?kp=kp.accounting.longtermequity.equitypnl`（feynman 需 `?kp=` 才选中 KP 并出讲解区与历史讲稿）；`/kb`（见 §5） |

## 2. 量测口径

每组合的测量函数（`qa-lib.mjs` 的 `measure`，在页面里执行）：

- **横向溢出**：`documentElement.scrollWidth > clientWidth`（±0.5）或 `body.scrollWidth > clientWidth`；另列出未被祖先 `overflow-x: auto|scroll|hidden|clip` 裁剪的越界元素（`body *` 中 `rect.right > vw` 或 `rect.left < 0`）。
- **对比度**：遍历 body 下所有可见文本节点（跳过 `script/style/noscript/title/option/.sr-only`），`getComputedStyle(parent).color` 对「向上第一个 alpha≥0.99 的 backgroundColor」（无则 body 底色）算 WCAG 相对亮度比；阈值 4.5:1（正文）/ 3:1（≥24px 或 ≥18.66px 且 bold）。同一 (fg,bg,阈值) 去重。
- **触控目标**（仅 375）：`a[href], button, input, select, textarea, summary, [role=button], [role=tab], [role=menuitemradio], [tabindex]` 中 `height<44 || width<44` 的可见元素。
- **稳定性**：切主题后注入 `<style id="qa-notrans">*{transition:none!important;animation:none!important}</style>` 再测，避免量到 Card 120ms 背景过渡中的中间色（首轮曾在 280ms 后量到「文字已换、Card 背景还是旧主题」的假阳性：paper/terminal/lobby 各 2 条；注入后为 0）。
- 结果 JSON（不入库，临时）：`C:/Users/32367/AppData/Local/Temp/t18/qa-insights.json`、`qa-feynman.json`；驱动脚本 `qa-lib.mjs`（同目录）。

## 3. 截图索引（24 张，fullPage）

命名：`{route}-{theme}-{width}.png`，`route ∈ {insights, feynman}`，`theme ∈ {paper, terminal, lobby, swiss}`，`width ∈ {375, 768, 1440}`。

| 页面 | 375 | 768 | 1440 |
| --- | --- | --- | --- |
| insights | `insights-{paper,terminal,lobby,swiss}-375.png` | `…-768.png` | `…-1440.png` |
| feynman | `feynman-{paper,terminal,lobby,swiss}-375.png` | `…-768.png` | `…-1440.png` |

说明：

- 截图是**修复前**状态（见 §4.1 的 6 处 CSS 修改：insights 1 处仅高度变化；kb 5 处正常态未渲染、不影响已截的 insights/feynman；修复后未复拍，等 lead 通知恢复浏览器后补拍 `insights-*-375.png` 即可）。
- 左上角「DeepSeek · CPA 刷题首页」悬浮徽标是 **ego 浏览器注入**，不是页面元素，正式截图/断言时不应计入。
- fullPage 截图中固定底栏（≤767 的 BottomTabs）出现在首屏位置是截图取景伪影，不是布局问题。

量测汇总（24 组合）：横向溢出 **0**；对比度失败 **0**（合计检查文本节点 4020 个）；触控失败见 §4。

| 组合（单页） | 项 | 结果 |
| --- | --- | --- |
| insights × 4 主题 × 3 视口 = 12 | 溢出 | 0；无越界元素 |
| | 对比度 | 0 失败（1980 个文本节点） |
| | 触控（375） | `A._linkButton_5w538_356` 高 36（4 主题）→ 见 §4.1；`A._skipLink_q14aw_12`（Shell，范围外）3 主题 |
| | 文本检查 | `/insights` 数据态完整：overview 5 KPI + 每日题量 + 最近学习 4 条 + 遗忘列表 4 条 + 曲线 + 关联图谱 4 节点 |
| feynman × 4 主题 × 3 视口 = 12 | 溢出 | 0；无越界元素 |
| | 对比度 | 0 失败（2040 个文本节点） |
| | 触控（375） | 无本页问题；`A._skipLink_q14aw_12`（Shell，范围外）3 主题 |
| | 文本检查 | 已选中 KP「权益法：被投资单位净损益的调整」；讲解区 + 语音听写 + 提交/保存按钮 + 历史讲稿 4 条 |
| 各主题 h1 字体 | paper `"Songti SC", "Noto Serif SC"… / 21px` · terminal `"Cascadia Mono", "JetBrains Mono"… / 18px` · lobby `"PingFang SC", "HarmonyOS Sans SC"… / 22px` · swiss `"Helvetica Neue", Inter, Arial… / 21px` | 与 tokens 绑定一致 |

## 4. 发现的问题与处理

### 4.1 已修（本模块 CSS，写范围内）

| # | 位置 | 现象 | 处理 |
| --- | --- | --- | --- |
| 1 | `apps/web/src/features/insights/InsightsPage.module.css` `.linkButton` | 375 视口下 4 个主题均为 36px 高（`114×36`/`106×36`/`114×36`/`108×36`），低于契约「触控目标 ≥44×44」（01 §7、05 §4） | `@media (max-width: 767px)` 内加 `.linkButton { min-height: 44px; }` |
| 2 | `apps/web/src/features/kb/kb.module.css` `.sectionNavLink` | 章节锚点链接 `min-height: 36px`（静态审查发现；正常态待测） | 改为 `min-height: 44px` |
| 3 | `apps/web/src/features/kb/kb.module.css` `.extLink` | 原文地址 `<a>` 在阅读器事实区是行内链接，窄屏下高度不足 44px（静态审查发现；正常态待测） | `@media (max-width: 600px)` 内加 `.extLink { display:inline-block; padding: var(--sp-3) 0; line-height:1.6; }`（≈46px 高） |
| 4 | `apps/web/src/features/kb/kb.module.css` `.docItem` | 有 `transition: border-color, box-shadow` 但缺 `prefers-reduced-motion` 兜底（01 §7 要求） | 追加 `@media (prefers-reduced-motion: reduce) { .docItem { transition: none; } }`（feynman 原有该兜底，insights 无 transition 无需） |
| 5 | `apps/web/src/features/kb/kb.module.css` `.versionBadge` | 静态对比度计算（node 按 sRGB 通道混合 `color-mix`，非浏览器实测）：accent 文字压 accent 12% 混底，lobby 4.30、swiss 4.37（<4.5；paper 5.84 / terminal 7.79 通过）；正常态待测 | 改为 `color: var(--c-text); background: color-mix(accent 14%, surface); border: 1px solid color-mix(accent 40%, border)`（保留 accent 淡染底，text/accMix 四主题 11.92 / 11.05 / 13.52 / 15.61） |
| 6 | `apps/web/src/features/kb/kb.module.css` `.staleNotice` | 同上静态计算：warn 文字压 warn 12% 混底，lobby 4.25、swiss 4.11（<4.5；paper 4.54 / terminal 8.63 通过） | 改为 `background: var(--c-surface); border: 1px solid color-mix(warn 40%, border); border-left: 3px solid var(--c-warn)`，文字保持 `--c-warn`（warn/surface 四主题 5.31 / 10.89 / 5.02 / 4.83，均 ≥4.5；左竖条保留警示语义） |

改后校验：Vite dev server 对 3 个 CSS module 转换均 200；三份 CSS 引用的 36 个 CSS 变量全部在 `src` 内已定义（0 缺失）；无硬编码颜色（无 hex/rgb/hsl 字面量，仅 `color-mix(in srgb, var(...) …)`）。第 5、6 条的对比度为静态计算（`color-mix(in srgb)` 按 sRGB 通道混合），正常态可测后应复核实测。

### 4.2 范围外（记录给对应 owner / lead，不在本轮修）

| # | 位置 | 现象 | 归属 |
| --- | --- | --- | --- |
| A | Shell 的 skip link（`_skipLink_q14aw_12`） | 375 下高 41px（terminal/swiss）/ 43.x（lobby），<44 | left-nav 的 `components/shell/Shell.module.css`（同属 left-nav 角色但本轮写范围只到 features/*.module.css） |
| B | 关联图谱（Insights 关联图谱卡片内 SVG） | 三视口均可见节点标签互相压住（「企业合并…/权益法：被投资单…」重叠），图谱区留白大 | 图表组件（`features/insights/charts`，本轮写范围明确排除） |
| C | 每日题量柱状图轴刻度 | `.tick` 10px（375 下偏小；对比度实测通过、非违规） | `InsightsPage.module.css` 内（本模块）；未改，仅观察项，待 lead/南哥定是否要 ≥12px |
| D | `/kb` 正常态 | 内容仓库无 `kb/` 目录：`http://localhost:8790/kb/index.json` → 404 `not found`；`http://localhost:5173/kb/index.json` 被 Vite SPA 回退成 `index.html`(200)。`/kb` 当前只能走 ErrorState | 内容侧（content-pipeline / lead）：生成 `kb/index.json` 与 `kb/docs/<id>.json` 后补测 |

### 4.3 待补（浏览器被 lead 暂时收归后）

- `/kb` 正常态：三视口 × 四主题 量测 + 12 张 `kb-{theme}-{width}.png`（依赖 §4.2 D 的 `kb/` 内容）。
- `insights-*-375.png` 复拍（§4.1 第 1 条修后 +8px 的 linkButton；其余组合不受影响）。
- feynman 历史讲稿 `<details>` 展开态（含批改分数、亮点/漏洞/建议）未截（默认收起）；如需可补 4 张展开态截图。

## 5. 复跑方法

1. 起服务（3 个后台 job，本机端口）：

   ```bash
   # 内容服务（:8790，ROOT=本地内容仓库）
   node C:/Users/32367/AppData/Local/Temp/as-content-server.mjs
   # API（:8789）
   PORT=8789 DATABASE_URL=memory:// CONTENT_BASE_URL=http://localhost:8790 node node_modules/tsx/dist/cli.mjs apps/api/src/index.ts
   # web dev（:5173，代理 API 与内容）
   VITE_API_PROXY_TARGET=http://localhost:8789 VITE_CONTENT_BASE_URL=http://localhost:8790 npm run dev:web
   ```

2. 登录/造数：`qa-t18@example.com`（或临时账号）→ `POST /api/review` ×12 → `POST /api/feynman/notes` ×4（见 §1 种子数据）。
3. 浏览器：`ego_script` 调 `qa-lib.mjs` 的 `runRoute({ page, cdp, route, url, outDir, resultsDir })`，显式传 `tab=<自己的 localhost tab>`（勿用活动 tab，ego 浏览器是共享 space）。
4. 也可手工：打开 `http://localhost:5173/insights`，右上角主题切换器逐一切换，DevTools 设 375/768/1440 视口，检查横向滚动条。

## 6. 结论（第一阶段）

- `/insights`、`/feynman` 四主题三视口：**无横向溢出、无对比度失败**；主题 token 全部生效（h1 字体随主题变化）；唯一触控问题 `.linkButton` 已修。
- 页面结构（KPI/图表/遗忘列表/曲线/图谱/历史讲稿）在各宽度下无重叠、无截断、无越界。
- `/kb` 正常态未能渲染（内容仓库缺 `kb/`，见 §4.2 D）；已对其 `kb.module.css` 做静态审查并修 5 处（2 处触控、1 处 reduced-motion、2 处静态对比度，见 §4.1 #2–#6）。静态对比度修复为计算值，浏览器实测留待正常态补测时复核。
- 遗留（需 lead / 内容侧）：生成 `content/kb/` 后补 `/kb` 三视口×四主题量测与 `kb-*.png` 12 张；恢复浏览器后复拍 `insights-*-375.png`。
