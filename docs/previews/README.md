# T05 · 风格预览（四版，待南哥选定）

> 状态：**南哥已定（2026-12-28）——四套全部保留为可切换主题**（右上角「主题」随时换；正式 token 见 `apps/web/src/styles/tokens.css`，选型记录见 `docs/design/风格选定.md`）· 2026-12-28 · 角色 left-nav · 任务 T05
> 本目录是「同一屏内容、四种气质」的静态视觉预览，供南哥选定 v1 视觉方向。选定后由 T06 把该版 token 落成正式的 `apps/web/src/styles/tokens.css`，并在 `docs/design/风格选定.md` 的选型记录表登记。**这里的 token 只是草案，不是最终 tokens.css。**

## 打开方式

1. 双击 `index.html`（导航页）：四版入口卡片 + 阅读说明。
2. 打开 `对比.html`：四版并排缩略（每张缩略是实时 `<iframe>`，改任一版本页立即跟着变）+ 差异对照表 + 倾向说明。
3. 逐版打开 `风格-A.html` / `风格-B.html` / `风格-C.html` / `风格-D.html`：从上到下依次是
   - 01 桌面主屏（1440 设计宽，自动适配到 375 及以下）；
   - 02 「设计要点」说明块（每版 5 条差异 + 风险提示）；
   - 03 手机 375 缩略（含底部 4 tab）+ 登录页缩略。
4. `对比.png` 是 `对比.html` 在 1440 宽下的 Edge 无头截图（静态存档，和实时页面不一致时以 `对比.html` 为准）。

**自包含说明**：每份都是单文件 HTML —— CSS 全部内联、字体走系统字体栈、无外链 CDN / 网络字体 / 外链图片 / 网络请求；不依赖 JS（仅 `对比.html` 有约 15 行内联脚本做缩略缩放，禁 JS 也能看）。用 `file://` 直接打开即可。

## 文件清单

| 文件 | 说明 |
| --- | --- |
| [`index.html`](index.html) | 导航页：四版入口卡片（含 3 色 swatch 与 3 条差异）、阅读说明 |
| [`对比.html`](对比.html) | 并排对比：4 张实时 iframe 缩略、差异对照表（11 行）、倾向与使用建议 |
| [`对比.png`](对比.png) | `对比.html` 的 1440 宽静态截图（Edge 159 无头模式） |
| [`风格-A.html`](风格-A.html) | 方案 A · 纸墨账簿（Paper Ledger） |
| [`风格-B.html`](风格-B.html) | 方案 B · 数据终端（Data Terminal） |
| [`风格-C.html`](风格-C.html) | 方案 C · 游戏大厅（Game Lobby） |
| [`风格-D.html`](风格-D.html) | 方案 D · 极简瑞士（Swiss Minimal，可选版） |
| [`README.md`](README.md) | 本文件：打开方式、差异速览、token 草案表、验收自检 |
| [`../design/风格选定.md`](../design/风格选定.md) | 状态「待南哥选定」+ 四版摘要 + 选型记录表（待填） |

> HTML 里四版共用一套骨架 CSS（内联在每页 `<style>` 第一位），差异全部写在 `<html data-theme="a|b|c|d">` 对应的 `[data-theme="x"]{…}` 块里，方便对照与后续抽取。

## 每版同一屏内容（四版完全一致，已冻结）

- **TopBar**：Logo（A 印章「账」/ B 方框「ACC」/ C 圆角「学」/ D 红方块「A」）、搜索框（placeholder「搜索知识点、题目（支持近义词）」+ 键盘提示）、今日圆环 `56/150`、头像「南」+ 昵称「南哥」（C 版另有 `Lv.7` 金色等级胶囊）。
- **左侧双层栏**：上层 5 个同级学科（会计学「主线」/ 税法 / 经济法 / 战略与风控 / 综合素质，各带线形图标）；下层当前学科「会计学 · 章节」树（01 总论 ~ 07 资产减值，02 存货展开 4 个 KP，当前 KP「存货的初始计量」）。
- **今日推流卡**：学科 tag「会计学」、KP 名「存货的初始计量」、题号 `q.accounting.202612.0001`、题干「下列各项中，不应计入外购存货成本的是（ ）。」、4 选项 A–D（示例已选 C 且正确）、结果行「✓ 回答正确 · 正确答案 C · 用时 32s」、解析（1 段）、来源 `src.mof-2025-accounting · 第三章 存货 第一节` + 真题印证 `2025-CPA-会计-单选-03`、置信度 `0.89 已核验` + 四维条（来源层级 0.85 / 真题印证 1.00 / 时效性 1.00 / 多源一致 0.70）、「下一题 →」/「跳过」按钮、收藏图钉。
- **右侧面板 4 模块**：01 错题（10）、02 易错点（10）、03 近日重复搜索（3）、04 重复做错（4）；每模块 3 条示例条目（如「固定资产的后续支出 · 错 3 次」「存货的期末计量 · 错 8 次」）。
- **手机 375 缩略**：TopBar（Logo、品牌、圆环、面板按钮）+ 紧凑题卡（tag / KP / 题号 / 题干 / 4 选项 / 结果 / 下一题）+ 底部 4 tab（今日 / 学科 / 综合素质 / 搜索，当前「今日」）。
- **登录页缩略**：Logo + 品牌「会计研习社 · CPA 日课 · 每日 150 题」、标题「登录 / 注册」、邮箱与密码输入、「登录」主按钮、注册 / 忘记密码链接。
- **设计要点块**：每版 5 条差异（主色 / 字体 / 圆角阴影 / 密度 / accent 角标用法）+ 1 条风险提示。

> 说明：题号、来源 ID、模块计数、KP 名、选项文字与所有数值（56/150、0.89、10 等）均为演示用的**示例内容**，不代表数据库中的真实数据；正式页面由 T06 及后续任务接入契约数据。

## 四版差异速览（每版 ≥ 3 条）

| 维度 | A 纸墨账簿 | B 数据终端 | C 游戏大厅 | D 极简瑞士（可选） |
| --- | --- | --- | --- | --- |
| 主色 | 暖纸 `#F4EEE2` + 墨 `#2B241B`，朱砂 `#9A2F1E` 只作「朱批」 | 深墨 `#0A0E13` + 青绿 `#4FD1C5`（唯一强调色） | 电光紫 `#6C4DFF` + 金 `#FFC53D`，淡紫渐变底 + 白卡浮起 | 瑞士红 `#D0261A` + 纯黑 `#111`，暖白 `#F2F2EF` 底 |
| 字体 | 宋体显示 27px / 无衬线正文 15px（行高 1.75） | 全等宽栈，正文 13px / 题干 22px | 圆润无衬线 800，题干 24px / 按钮 46px | 单一无衬线族 800，题干 32px / base 14px |
| 圆角 · 阴影 | 2–8px 小圆角，几乎无投影：3px 双线 + 页边红线 + 虚线分隔 | 0–4px 直角、1px 描边 + 青色微光、点阵底 | 10 / 16 / 24px 大圆角 + 三层紫色投影 + 4px 立体底边 | 0 圆角 0 阴影：2px 黑线 + 8px 红顶条 |
| accent 角标用法 | 印章 Logo、朱砂描边方章 tag、朱批色「回答正确」、置信度墨绿圆章 | 指令 / 方括号语言：`> `、`// QUESTION :: SINGLE :: 0x2A`、`$ >`、`[10]` | `Lv.7` 金胶囊、紫渐变 tag、金徽章「主线」、`✓ 选对` 绿光、金→紫渐变条 | 红色只给「编号 / 激活 / 正确」：实心直角 tag、01–04 大号红序号、黑底学科选中 |
| 密度 | 中低（卡内边距 22–30px，选项 44px） | 高（卡内边距 16px，选项 40px，右面板 6px 行距） | 中等（选项 52px，右面板 4 张独立白卡） | 低（大留白，选项 48px 用 1px 黑横线分隔） |

## token 草案表

> 数值取自各版页面 `<html data-theme="x">` 下**真实生效**的 `[data-theme="x"]` 块（从生成源码抄录）。仅用于预览对比，不是 `apps/web/src/styles/tokens.css`。
> 间距 `--sp-*` 在预览里是字面值（未设 CSS 变量）；`--sp-4` 一行为按 4px 步进起草的建议值。

| token | A 纸墨账簿 | B 数据终端 | C 游戏大厅 | D 极简瑞士 |
| --- | --- | --- | --- | --- |
| `--c-bg` | `#F4EEE2` | `#0A0E13` | `#EFEBFF` | `#F2F2EF` |
| `--c-surface` | `#FCF8EF` | `#10161E` | `#FFFFFF` | `#FFFFFF` |
| `--c-surface-2` | `#EFE6D5` | `#16202B` | `#F7F3FF` | `#E9E9E5` |
| `--c-border` | `#D9CCB4` | `#243244` | `#E3DBFF` | `#111111` |
| `--c-border-strong` | `#B7A382` | `#36506B` | `#C9BBFF` | `#111111` |
| `--c-text` | `#2B241B` | `#D6E2EE` | `#241B45` | `#111111` |
| `--c-text-muted` | `#6D6150` | `#8397AB` | `#6E6390` | `#666662` |
| `--c-accent` | `#9A2F1E` | `#4FD1C5` | `#6C4DFF` | `#D0261A` |
| `--c-accent-contrast` | `#FFF9EE` | `#06201D` | `#FFFFFF` | `#FFFFFF` |
| `--c-success` | `#3D6B4E` | `#4ADE80` | `#0B7A45` | `#157A4B` |
| `--c-warn` | `#8A5F16` | `#FBBF24` | `#B45309` | `#B35900` |
| `--c-danger` | `#A3281B` | `#F87171` | `#D92D3A` | `#D92419` |
| `--c-info` | `#3C5A74` | `#60A5FA` | `#1D6FE0` | `#1D4ED8` |
| `--c-focus` | `#9A2F1E` | `#4FD1C5` | `#6C4DFF` | `#1D4ED8` |
| 扩展色（仅该版） | — | — | `--c-gold:#FFC53D`、`--c-gold-ink:#4A2C00` | `--c-border-soft:#D5D5D0` |
| `--font-display` | `"Songti SC","Noto Serif SC","Source Han Serif SC","STSong",SimSun,Georgia,serif` | `"Cascadia Mono","JetBrains Mono",Consolas,"Microsoft YaHei UI","PingFang SC",monospace` | `"Baloo 2","Nunito","PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",sans-serif` | `"Helvetica Neue","Inter","Arial","PingFang SC","Microsoft YaHei",sans-serif` |
| `--font-body` | `"PingFang SC","Microsoft YaHei","Noto Sans SC","Helvetica Neue",sans-serif` | 同 display（全等宽） | `"PingFang SC","Microsoft YaHei","HarmonyOS Sans SC","Noto Sans SC",sans-serif` | 同 display |
| `--font-mono` | `"Cascadia Mono",Consolas,"SFMono-Regular",Menlo,monospace` | `"Cascadia Mono","JetBrains Mono",Consolas,"SFMono-Regular",monospace` | `"JetBrains Mono","Cascadia Mono",Consolas,"SFMono-Regular",monospace` | `"SFMono-Regular","Cascadia Mono",Consolas,"Liberation Mono",monospace` |
| `--fs-base` | `15px` | `13px` | `15px` | `14px` |
| `--fs-2xl`（题干） | `27px` | `22px` | `24px`（题干实际用 24px 字重 800） | `32px` |
| `--lh-body` | `1.75` | `1.6` | `1.7` | `1.65` |
| `--r-sm` | `2px` | `2px` | `10px` | `0px` |
| `--r-md` | `4px` | `3px` | `16px` | `0px` |
| `--r-lg` | `8px` | `4px` | `24px` | `0px` |
| `--sh-1` | `0 1px 0 rgba(43,36,27,.07)` | `0 0 0 1px rgba(79,209,197,.08),0 0 18px rgba(79,209,197,.05)` | `0 2px 0 rgba(36,27,69,.08)` | `none` |
| `--sh-2` | `0 3px 10px rgba(43,36,27,.09)` | `0 10px 30px rgba(0,0,0,.45)` | `0 10px 24px rgba(108,77,255,.16)` | `none` |
| `--sh-3` | `0 10px 26px rgba(43,36,27,.14)` | `0 18px 44px rgba(0,0,0,.55)` | `0 18px 44px rgba(108,77,255,.24)` | `none` |
| `--sp-4`（4px 步进，起草建议） | `16px` | `12px` | `16px` | `16px` |
| `--kp-marker`（当前 KP 前符号） | `"▪ "` | `"> "` | `"▸ "` | `"■ "` |

**对比度（主强调色上的反色文字，程序计算）**：A `#FFF9EE` on `#9A2F1E` ≈ **7.1 : 1**；B `#06201D` on `#4FD1C5` ≈ **9.2 : 1**；C `#FFFFFF` on `#6C4DFF` ≈ **5.1 : 1**；D `#FFFFFF` on `#D0261A` ≈ **5.3 : 1** —— 均 ≥ 4.5 : 1。B 为深色版，light theme 的正文/次级文字对比度（`#D6E2EE`、`#8397AB` on `#0A0E13`/`#10161E`）均 ≥ 4.5 : 1。

**选定后 T06 需要补齐、但预览里还没做的**：完整组件八态（hover / focus-visible / disabled / active …，预览只给了 hover 与 focus 轮廓）、深色/浅色切换策略、动效 token（时长 / 缓动）、头像与图标正式方案、触控目标 44px 的逐项复核、正式字体授权（如需引入字体文件，本预览只用系统字体栈）。

## 验收自检

- [x] 3 版 + 可选 D：`风格-A.html`、`风格-B.html`、`风格-C.html`、`风格-D.html` 四份都在 `docs/previews/`。
- [x] 每版包含：TopBar、左侧双层栏（5 学科 + 章节树）、今日推流卡（tag / KP / 题号 / 题干 / 4 选项 / 解析 / 来源 / 置信度 / 下一题）、右侧 4 模块（带示例条目）、手机底部 4 tab 缩略、登录页缩略、设计要点块（每版 5 条差异，≥ 3）。
- [x] 单文件自包含、无外链：对 6 个 HTML 执行 grep，无 `http(s)://`、无 `<link`、无 `<script src`、无 `@import`、无 `url(` —— 零命中。
- [x] 1440 与 375 无横向溢出：Edge 159.0.4402.78 无头 CDP 实测 `document.documentElement.scrollWidth == clientWidth`（1440 与 375 两档），且逐元素溢出扫描（排除被 `overflow-x:auto` 容器裁剪的对比表）计数为 0；6 个页面 × 2 档共 12 次全部通过。
- [x] `对比.html` 可直接双击打开（缩略为 `<iframe>` 实时渲染，差异表在 375 宽下容器内横向滚动、页面本身不溢出）。
- [x] `index.html` 导航页可打开，链向四版 + 对比 + README + 风格选定。
- [x] `docs/design/风格选定.md`：状态「待南哥选定」+ 四版摘要 + 选型记录表（待填）。
- [x] 写范围仅 `docs/previews/**` 与 `docs/design/**`；未改 `apps/web`、`packages/*`、根配置、`docs/**` 其他文件。

## 一句话推荐

**偏「学习工具、耐看」选 A（纸墨账簿）；偏「打卡动力、打开就想刷」选 C（游戏大厅）**——B 阅读效率最高但深色作唯一主主题偏挑人，D 海报感最强、做主界面偏冷；最终由南哥定，选定后 T06 把该版 token 落成正式 tokens.css。
