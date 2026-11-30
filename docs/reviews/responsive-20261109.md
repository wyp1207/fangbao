# 5173 响应式 / 浏览器缩放布局只读诊断（2026-11-09）

> 范围：本机 `http://127.0.0.1:5173` 的 `/dashboard`、`/robot-status`、`/alarms`、`/reports`。
> 方式：Playwright headless chromium（153.0.8010.12，DPR=1），用 viewport 模拟 1920×1080 在 100%/125%/150%/175%/200% 缩放后的 CSS 像素尺寸。
> 约束：**未重启任何服务**、未使用 msedge、无可见窗口、未改业务代码/数据；只新增诊断脚本、截图与本报告。
> 数据源：本机 dev 后端（admin 账号，只读页面），告警 243 条、接口健康 1 条后台循环。

## 0. 结论摘要

- **Dashboard 是唯一发生“整页级”横向爆版的页面**：`.board` 没有声明列模板，隐式 `auto` 列的 min-content 被顶栏撑到 **1124px**；视口 1100/960 时整块 header/subbar/body 都按 1124px 排版，`.board{overflow:hidden}` 把右侧直接裁掉。960 时右栏 210px 中只有 **54px** 可见（约 74% 出屏）。
- **1280 顶栏品牌消失**：8 个 `min-width:104px` 的导航把 `.hdr-center` 的 min-content 顶到 1111.6px，`.logo` 因 `min-width:0` 被压成 **14px**，`.brand` 实际落在“首页”标签下面（重叠 64.2×21px）。
- **1100/960 状态带互相压字**：`.sb-left`（510px）与居中 `.clock`（502–622）重叠 24px；`.sb-right` 被裁到视口外（960 时 906.6–1108，148px 不可见）。
- **960 短屏纵向也挤爆**：body 只有 420px，左栏两个视频面板各 54px，而内容高 76px；空态标题被 flex 居中拉到面板上方（子元素 top=123.5 < 父 top=145），按钮 bottom=220.5 > 面板 bottom=199，被裁。
- **Alarms 操作列文字折行**：`工单195` 被塞进 26×24 的 `.act`，`scrollHeight=38 > clientHeight=22`，3 行文字溢出按钮（1280/960 均复现，10 行告警中 8 行有该按钮）。
- Reports 本身没有溢出/裁切，只有 KPI 10 张卡在 1280 变 9+1、960 变 7+3 的观感问题；960 下 9 列考核表 902px 仍放得下（列宽 80–90px，偏挤）。
- 另有跨尺寸问题：Dashboard 挂载时 `Twin.vue` 的 toast 固定在 top:16/z-index:200，**盖住顶栏右侧“系统管理”**，截图里常见 1–2 条相同 toast（疑似 Twin 因 `:key` 变化重挂载，每次 onMounted 都 toast）。

## 1. 方法与口径

| 项 | 值 |
|---|---|
| 浏览器 | Playwright 1.64 + chromium-1243（Chrome for Testing 153.0.8010.12），`--force-device-scale-factor=1` |
| 登录 | `POST /api/v1/auth/login`（admin），cookie 共享给页面；全程只 GET 页面 |
| 尺寸 | 1920×1080（100%）、1536×864（125%）、1280×720（150%）、1100×619（175%）、960×540（200%） |
| 等待 | `domcontentloaded` + 页面选择器 + 1.8s 数据渲染；截图前等 `document.fonts.ready` |
| 截图 | `docs/screenshots/responsive/<page>-<width>.png`（全部 20 张）+ 6 张补充（bottom/top） |
| 原始数据 | `_diag/responsive-20261109.json`、`_diag/responsive-detail-20261109.json` |

**重要口径**：Dashboard 的 `documentElement.scrollWidth` 会“说谎”。`.board` 是 `position:fixed; inset:0; overflow:hidden`，内部 1124px 的网格被裁后不再撑大文档，所以 1100/960 时文档仍是 1100/960。因此本报告同时记录 **`.board` 子块实际 rect**，不能只看 `scrollWidth > clientWidth`。

检查项：
1. `documentElement.scrollWidth/clientWidth`、body 同项；
2. `.hdr`、`.hdr-center`、`.hdr-right`、`.subbar`、`.sb-left/.clock/.sb-right`、`.body` 三栏、`.panel/.t-panel`、表格、按钮的 `getBoundingClientRect`；子块越出父容器或同层两两相交即记录；
3. 元素自身 `overflow-x:hidden/clip` 且 `scrollWidth > clientWidth+1` 的文字列表（按超出量排序，前 5）；
4. 元素被最近滚动/裁剪祖先裁掉（表格单元格、按钮）；
5. 计算字号（验证是否随视口变化）。

## 2. 总表：页面 × 宽度

| 页面 | 宽度×高（缩放） | 文档 scrollWidth/clientWidth | 子块溢出 / 重叠（rect 证据见 §3） | 截断前 5 计数 | 结论 |
|---|---|---:|---|---:|---|
| dashboard | 1920×1080（100%） | 1920 / 1920 | 无 | 0 | 通过（仅 toast 浮层，见 §3.6） |
| dashboard | 1536×864（125%） | 1536 / 1536 | 无 | 2 | 轻微：消息列 302/280，裁 22px |
| dashboard | 1280×720（150%） | 1280 / 1280 | `.logo` 仅 14px；`.brand` 与“首页”标签重叠 64.2×21 | 8 | 较严重：品牌被盖、消息列 302/150（裁 152px） |
| dashboard | 1100×619（175%） | 1100 / 1100（**board 列 1124，裁 24**） | `.hdr-center`(22–1094)×`.hdr-right`(991.6–1102) 重叠 102.4×33；`.sb-left`(16–526)×`.clock`(502–622) 重叠 24×17.3；右栏 906–1116，裁 16px | 4 | 严重 |
| dashboard | 960×540（200%） | 960 / 960（**board 列 1124，裁 164**） | 同上；右栏 906–1116，**仅 54/210px 可见**；`.embed` 54 高 vs 内容 76；`.ctrl-body` 243>204 | 4 | 严重 |
| robot-status | 1920×1080（100%） | 1920 / 1920 | 无 | 0 | 通过 |
| robot-status | 1536×864（125%） | 1536 / 1536 | 无 | 0 | 通过 |
| robot-status | 1280×720（150%） | 1280 / 1280 | 无 | 0 | 通过 |
| robot-status | 1100×619（175%） | 1100 / 1100 | 无 | 0 | 通过 |
| robot-status | 960×540 | **963 / 960（+3.4）** | `.right`/UserMenu 908–963.4，右侧 3.4px 被裁；无重叠 | 0 | 轻微 |
| alarms | 1920×1080 | 1920 / 1920 | 页面无溢出；操作列 `工单195` 按钮 26×24，内容 38 高 | 0 | 页面通过，组件不通过（§3.5） |
| alarms | 1536×864 | 1536 / 1536 | 同上 | 0 | 同上 |
| alarms | 1280×720（重点） | 1280 / 1280；表格 1222/1222 | 同上；行高 63（告警内容 2 行），按钮文字再溢出 | 0 | **中**：操作列文字折行/溢出 |
| alarms | 1100×619 | 1100 / 1100；表格 1042/1042 | 同上 | 0 | 同上 |
| alarms | 960×540 | **963 / 960（+3.4）**；表格 902/902 | 同上；末列 `⟲` 894–920 仍在面板 946 内 | 0 | 中 |
| reports | 1920×1080（100%） | 1920 / 1920 | 无；KPI 10 张单行 | 0 | 通过 |
| reports | 1536×864（125%） | 1536 / 1536 | 无；KPI 10 张单行 | 0 | 通过 |
| reports | 1280×720（150%） | 1280 / 1280 | 无；KPI 9+1（“电量区间”单独一行） | 0 | 通过（观感问题） |
| reports | 1100×619（175%） | 1100 / 1100 | 无；KPI 8+2 | 0 | 通过（观感问题） |
| reports | 960×540 | **963 / 960（+3.4）** | KPI 7+3；9 列考核表 902/902，列宽 80–90px（首列 251） | 0 | 轻微（偏挤） |

> 说明：`robot-status/alarms/reports` 的 963/960 是同一个原因——控制台顶栏 8 个 104px 导航 + UserMenu，右缘 963.4px，超出 3.4px；不是页面内容溢出。

## 3. 重点问题与 rect 证据

### 3.1 Dashboard 整页被 1124px 隐式网格撑爆（P0）

- `.board { position:fixed; inset:0; display:grid; grid-template-rows:54px 40px minmax(0,1fr) 26px; overflow:hidden }`（`web/src/pages/Dashboard.vue:1445-1449`）**没有 `grid-template-columns`**。唯一隐式列是 `auto`，其最小尺寸取子项 min-content；`.hdr` 的 min-content 在 1100/960 为 **1124px**。
- 实测同一时刻：
  - `.board` rect `{x:0,w:960,right:960}`，但 `getComputedStyle(board).gridTemplateColumns = "1124px"`；
  - `.hdr/.subbar/.body` 均为 `{x:0,w:1124,right:1124}`；
  - `.body` 三栏 `left 8–238`、`center 246–898`、`right 906–1116` → 960 视口只有 54px 的右栏可见；1100 时右栏 906–1116 被裁 16px。
- `.board{overflow:hidden}` 把 164px 裁掉，所以 `documentElement.scrollWidth` 仍是 960，**自动化如果只查 scrollWidth 会漏报**。
- 根因链：`.board` 隐式 `auto` 列 → `.hdr` min-content 1124 → `.hdr-center` 的 min-content = 两段 `TopNav`（各 434）+ 标题 + 间距 = 1072；`TopNav .nav-tab{min-width:104px}`（`web/src/components/TopNav.vue:148`）且 8 个标签不折叠。
- 截图：`dashboard-960.png`、`dashboard-1100.png`。

### 3.2 1280 顶栏 logo 被挤成 14px，品牌压在“首页”下面

- 1280 实测 `.hdr` 轨道 `13.9531px 1111.64px 110.406px`：
  - `.logo {x:14,w:14,right:28}`；
  - `.brand {x:75.8,y:16,w:89.1,right:164.9}`，已经越出 `.logo`，但被后绘制的 `.nav-tab`“首页” `{x:36,right:140,y:10-43}` 盖住 → 重叠 **64.2×21px**；
  - `.hdr-center {x:36,w:1111.6,right:1147.6}`，`.hdr-right {x:1155.6,right:1266}`。
- 1100/960 更糟：`.logo` 宽 **0px**（仍绘制 30px 高的内容），`.hdr-center {x:22,right:1094}` 与 `.hdr-right {x:991.6,right:1102}` 重叠 **102.4×33px**（约 3379px²）。
- 原因：
  1. `.hdr-center`（`Dashboard.vue:1479`）未设 `min-width:0`，作为 `1fr` 轨道时 min-content=1072；
  2. `.logo{min-width:0}`（`Dashboard.vue:1480`）允许 auto 轨道被压到 0；
  3. ≤1240 的 `.hdr{grid-template-columns:auto auto minmax(0,1fr) auto}`（`Dashboard.vue:1855`）只有 3 个子项却声明 4 列，`.hdr-right` 落到第 3 个 0 宽轨道里，向左侧溢出；计算值 `0px 1072px 0px 0px` 就是证据。
- 截图：`dashboard-1280.png`、`dashboard-1100.png`。

### 3.3 1100/960 状态带（subbar）时钟与筛选互压、右侧统计被裁

- `.subbar{grid-template-columns:1fr auto 1fr}`（`Dashboard.vue:1589-1598`），`.clock{min-width:120px}`（`1657`），`.sb-left` 内容 510px 但 1fr 轨道只有约 **472px**（board 列 1124）：
  - `.sb-left {x:16,right:526}`；
  - `.clock {x:502,right:622}`（1100 与 960 相同，因为 board 列固定 1124）；
  - 重叠 **24×17.3px**，视觉上“当前设备”下拉与时间 `13:14:32` 压在一起。
  - `.sb-right {x:906.6,right:1108}`：960 时 148px 在视口外；`.subbar{overflow:hidden}`（≤1240 规则）把“定位状态”之后的统计全部裁掉。
- 1100 时 `.stat:nth-child(n+4)` 已隐藏，剩余 3 个统计本身只有 201px，并不宽；问题是它们仍排在 1124px 坐标系里，右缘 1108 > 1100 视口。
- 截图：`dashboard-1100.png`、`dashboard-960.png`。

### 3.4 960×540 短屏：固定行高/面板高把视频与控制区压扁

- `.board` 行高固定 `54px 40px 1fr 26px`，960×540 时 `.body` 只有 **420px**；左栏两个 `.grow` 视频各 **54px**，而空态内容需要 76px：
  - `.embed {h:54}`，`.embed-empty {h:54, scrollHeight:76}`；
  - `.embed-empty` 的标题 `b` 实际 `y:123.5`，父容器 `y:145` → **子元素跑到父容器上方 21.5px**（flex 居中对溢出内容的反向溢出）；
  - “更换地址”按钮 `y:194.5–220.5`，而 `.embed` bottom=199、`.t-panel` bottom=210 → 按钮下半截被 `.t-panel{overflow:hidden}` 裁掉（超出面板 10.5px）。
- 控制面板：`.ctrl-body` `clientWidth:204`、`scrollWidth:243`；`.ctrl-meta` `right:263.9` > 面板 `right:238`（裁 26px）；`.preset-list` 可视高 62，内容高 **1458**（预设位列表只看到 2 个）。
- 固定值：`.h-ctrl{height:200px}`（1686）、`.h-donut{208}`（1687）、`.h-msg{244}`（1692）、≤1440 的 182/196/216（1843-1846）、≤1240 的 168/190/200（1862-1865）。
- 截图：`dashboard-960.png`（下半部可见控制面板被底边截断）。

### 3.5 Alarms 操作列：26×24 固定按钮装不下“工单195”

- 表头 `操作` 列 `style="width:100px"`（`web/src/pages/Alarms.vue:309`），单元格里最多 8 个 `.act` 按钮（`Alarms.vue:327-344`），`.row-actions` 实测 **186px**；
- `.act{width:26px;height:24px}`（`web/src/styles/tokens.css:233-241`），`工单195` 是普通文本、无 `nowrap`：
  - rect `{x:1118,y:239,w:26,h:24}`；
  - `scrollWidth 26 / clientWidth 24`、**`scrollHeight 38 / clientHeight 22`** → 文字折成 3 行，超出按钮 16px；
  - 10 条告警里 8 条带该按钮（工单 195/194/193/192/191/190/189/188）。
- 表格本身在 1280 为 1222/1222、960 为 902/902，**页面级没有横向溢出**，问题是按钮内部文字与行高的局部错乱。
- 截图：`alarms-1280.png`、`alarms-1280-bottom.png`、`alarms-960.png`。

### 3.6 跨尺寸：Dashboard 的 Twin toast 盖住顶栏右侧

- `Twin.vue:886` 在 `onMounted` 里 `toast('拖动旋转、滚轮缩放；机器人位姿每秒刷新并做插值', 'ok', 3500)`；
- Dashboard 默认 `viewMode='3d'`（`Dashboard.vue:719`）并渲染 `<Twin :key="`${deviceId}-${robot.currentMap}`" compact />`（`1169`）；`:key` 在设备/地图数据到达后变化，Twin 重挂载 → 同一 toast 会叠 1–2 条；
- `ToastHost` 固定 `right:18px; top:16px; z-index:200`（`web/src/components/ToastHost.vue:19-24`），Dashboard `.hdr` 的 z-index 只有 40；
- 1920 实测 toast `{x:1570.5,y:16,w:331.5,h:34,right:1902}`，与“系统管理”标签 `{x:1571.25,right:1675.25,y:10-43}` 重叠约 **103.9×27px**；截图 `dashboard-1920.png` 中“系统管理”被盖；1536/1280 时 toast 同时压住右侧导航与状态带。
- 3.5s 后自动消失，属于“每次进入 Dashboard 都会出现 3.5 秒”的瞬态遮挡，但截图与用户第一眼都会看到。

### 3.7 Console 布局在 960 溢出 3.4px（robot-status/alarms/reports）

- 960 实测 `.hdr` 轨道 `0px 878px 55.36px`：`.logo` 宽 0、`.hdr-center 20–898`、`.right 908–963.4`；文档 `scrollWidth=963`。
- 8 个 `.nav-tab{min-width:104px}` + 7×6 gap = 874，加上左右两侧与 gap 就超过 960。
- `ConsoleLayout.vue:246-249` 的 `.tabs .tab:nth-child(n+3){display:none}` 和 `Dashboard.vue:1861` 的 `.tabs .tab:nth-child(n+4)` 都是**死代码**：实际渲染的是 TopNav 的 `.nav/.nav-tab`，`.tabs/.tab` 在模板里不存在（且 scoped 样式也穿不进子组件）。所以 8 个标签在 960 仍全部显示。
- 截图：`robot-status-960.png`、`alarms-960.png`、`reports-960.png`（右上角头像/箭头 3px 贴边被裁）。

### 3.8 Reports：没有溢出，只有压缩与 KPI 断行

- `.kpis{grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}`（`Reports.vue:344`）：10 张卡在 1280 排成 **9+1**（“电量区间”单独一行），960 排成 **7+3**；
- `.cols{grid-template-columns:1fr 1fr}`（`Reports.vue:356`）在 960 仍两列，每列 445px；但两张主表（3 列）和全宽 9 列考核表都放得下：9 列表 902px，列宽 80–90px（首列 251px）；未发现 `scrollWidth>clientWidth` 或裁切；
- 截图：`reports-1280.png`、`reports-960-bottom.png`。

## 4. 文字截断清单（`overflow:hidden` 且 `scrollWidth>clientWidth`）

只出现在 Dashboard「实时消息」表；均为 `td.c-text > span.ellipsis`（`white-space:nowrap; overflow:hidden; text-overflow:ellipsis`，属于“设计内省略号”，但 1280 的 150px 列宽让一半信息不可读）。

| 宽度 | 选择器 | sw / cw | 裁掉 | 文本 |
|---|---|---:|---:|---|
| 1536 | `tr:nth-of-type(27) td.c-text > span.ellipsis` | 302 / 280 | 22 | 联调-规则-1793158990 超严重上限：99.0%LEL（≥20.0） |
| 1536 | `tr:nth-of-type(28) td.c-text > span.ellipsis` | 302 / 280 | 22 | 联调-规则-1793158990 超提醒上限：15.0%LEL（≥10.0） |
| 1280 | `tr:nth-of-type(27) td.c-text > span.ellipsis` | 302 / 150 | **152** | 联调-规则-1793158990 超严重上限：99.0%LEL（≥20.0） |
| 1280 | `tr:nth-of-type(28) td.c-text > span.ellipsis` | 302 / 150 | **152** | 联调-规则-1793158990 超提醒上限：15.0%LEL（≥10.0） |
| 1280 | `tr:nth-of-type(29) td.c-text > span.ellipsis` | 279 / 150 | 129 | 任务「并发下发」下发后 30s 无进度，可能没收到订单 |
| 1280 | `tr:nth-of-type(23) td.c-text > span.ellipsis` | 252 / 150 | 102 | 演示-可燃气体 超严重上限：99.0%LEL（≥20.0） |
| 1280 | `tr:nth-of-type(14) td.c-text > span.ellipsis` | 219 / 150 | 69 | SF6 浓度 超严重上限：112.6ppm（≥80） |
| 1100 | `tr:nth-of-type(27) td.c-text > span.ellipsis` | 302 / 233 | 69 | 联调-规则-1793158990 超严重上限：99.0%LEL（≥20.0） |
| 1100 | `tr:nth-of-type(28) td.c-text > span.ellipsis` | 302 / 233 | 69 | 联调-规则-1793158990 超提醒上限：15.0%LEL（≥10.0） |
| 1100 | `tr:nth-of-type(29) td.c-text > span.ellipsis` | 279 / 233 | 46 | 任务「并发下发」下发后 30s 无进度，可能没收到订单 |
| 1100 | `tr:nth-of-type(23) td.c-text > span.ellipsis` | 252 / 233 | 19 | 演示-可燃气体 超严重上限：99.0%LEL（≥20.0） |
| 960 | 同上 4 条（列宽仍 233） | 302/233、302/233、279/233、252/233 | 69/69/46/19 | 同上 |

Alarms 的 `工单195` 不属于 `overflow:hidden` 截断（按钮 `overflow:visible`），而是**文字溢出按钮盒**：`scrollHeight 38 > clientHeight 22`，单独列在 §3.5。

## 5. 当前 CSS 断点清单（grep `@media`）

| 文件:行 | 断点 | 关键动作 / 问题 |
|---|---|---|
| `web/src/pages/Dashboard.vue:1818` | `max-width:1560px` | brand 16px、中心标题 15px、wing 14px |
| `web/src/pages/Dashboard.vue:1824` | `max-width:1780px` | 标题 `clamp(15px,1.25vw,20px)`、wing 22px、tab 缩小 |
| `web/src/pages/Dashboard.vue:1831` | `max-width:1600px` | tab、title gap、stat 11.5px |
| `web/src/pages/Dashboard.vue:1839` | `max-width:1440px` | 标题 clamp(13,1.15vw,16)、面板降高 |
| `web/src/pages/Dashboard.vue:1850` | `max-width:1240px` | 三栏 280/1fr/250、面板再降高、subbar overflow |

> 注意：`1560` 写在 `1780` **之前**，同为 max-width 时后者覆盖前者。1536 实测 `h1=19.2px`（1780 的 clamp），而不是 1560 想要的 15px——断点顺序写反，窄屏标题反而更大。

| 文件:行 | 断点 | 关键动作 / 问题 |
|---|---|---|
| `Dashboard.vue:1868` | `max-width:1240px` | 窄列 nowrap、legend/env 缩字、stick/donut 缩小 |
| `Dashboard.vue:1884` | `max-width:1100px` | 三栏 230/1fr/210、隐藏第 4+ 状态 |
| `Dashboard.vue:1890` | `max-width:860px` | 三栏模板、隐藏 wing |
| `ConsoleLayout.vue:134` | `max-width:1180px` | back 按钮缩小 |
| `ConsoleLayout.vue:218` | `max-width:1440px` | mini-title 15px、tab 13px |
| `ConsoleLayout.vue:224` | `max-width:1560px` | 隐藏 brand / mini-title |
| `ConsoleLayout.vue:228` | `max-width:1700px` | 隐藏 state/user、hdr gap 8 |
| `ConsoleLayout.vue:235` | `max-width:1500px` | 隐藏 user |
| `ConsoleLayout.vue:238` | `max-width:1180px` | tab padding 5/10、font 12.5 |
| `ConsoleLayout.vue:242` | `max-width:1500px` | 再隐藏 mini-title、logo min-width 0 |
| `ConsoleLayout.vue:246` | `max-width:820px` | **死代码** `.tabs .tab:nth-child(n+3)`，实际是 `.nav-tab` |
| `UserMenu.vue:271` | `max-width:1500px` | 用户菜单收窄 |
| `tokens.css:271` | `print` | 打印隐藏顶栏 |
| `ReportPrint.vue:181` | `print` | 打印样式 |

> `ConsoleLayout` 里的 `.tab` 规则（164、218、238、246）也大多是死代码：模板用 TopNav 的 `.nav-tab`，只有 `.mini-title/.brand/.hdr` 部分生效。`TopNav.vue`、`Alarms.vue`、`Reports.vue`、`RobotStatus.vue` **没有任何页面级响应式断点**；它们完全依赖全局 tokens + ConsoleLayout + `auto-fit` 网格。

## 6. 固定 px 清单（与本次问题直接相关）

| 选择器 / 属性 | 值 | 文件:行 | 影响 |
|---|---|---|---|
| `.board` 行 | `54px 40px minmax(0,1fr) 26px` | `Dashboard.vue:1448` | 540 高时 body 仅 420 |
| `.board` 列 | 未声明（隐式 `auto`） | `Dashboard.vue:1445-1449` | **1124px 整页爆版根因** |
| `.hdr` 列 | `auto 1fr auto`；≤1240 变 `auto auto minmax(0,1fr) auto` | `Dashboard.vue:1471/1855` | 4 列放 3 子项，右栏进 0 宽轨道 |
| `.hdr-center` | 无 min-width | `Dashboard.vue:1479` | 1fr 轨道 min-content=1072/1111 |
| `.logo` | `min-width:0` | `Dashboard.vue:1480` | 被压成 0–14px |
| `.body` 列 | `clamp(388px,26.9vw,477px) minmax(0,1fr) clamp(330px,22.9vw,411px)` | `Dashboard.vue:1675` | 右栏固定 330–411 |
| `.body` 列（≤1240/≤1100） | `280px/250px`、`230px/210px` | `Dashboard.vue:1852/1885` | 小屏仍三栏 |
| `.h-ctrl/.h-donut/.h-msg` | `200/208/244`；`182/196/216`；`168/190/200` | `Dashboard.vue:1686/1687/1692/1843-1846/1862-1865` | 短屏视频被压到 54px |
| `.clock` | `min-width:120px` | `Dashboard.vue:1657` | 状态带中部固定 120 |
| `.stat` | `white-space:nowrap` | `Dashboard.vue:1660` | 5 组状态不换行，宽 550 |
| `.brand/.board-title h1` | `white-space:nowrap` | `Dashboard.vue:1491/1550` | 不参与收缩 |
| `.nav-tab` | `min-width:104px`、nowrap | `TopNav.vue:147-148` | 8 个=832 + gap 42 |
| `.hdr`（控制台） | `height:54px`、`auto 1fr auto` | `ConsoleLayout.vue:104-106` | 960 顶栏超 3.4px |
| `.content` | `padding:8px 14px 16px` | `ConsoleLayout.vue:212` | 960 可用内容 932 |
| `table.grid` | 13px、`th{white-space:nowrap}` | `tokens.css:159/167` | 列头不换行 |
| `.act` | `26×24`、无 nowrap | `tokens.css:233-241` | “工单195”折 3 行 |
| 告警列宽 | `60/150/90/160/100` | `Alarms.vue:304-310` | 操作列名义 100，实际内容 186 |
| `.kpis` | `minmax(120px,1fr)` | `Reports.vue:344` | 9 卡 8+1 / 7+3 |
| `.cols` | `1fr 1fr` | `Reports.vue:356` | 960 每列 445 |
| `.toast-host` | `top:16px; right:18px; z-index:200` | `ToastHost.vue:19-21` | 盖住顶栏右侧 |

字体实测（全宽度不变）：`body 14px`、`.brand 18px→16px`（只在 1560 变）、`.nav-tab 14px`、`.stat 12px`、`table 13px`、`.tag 14px`；只有 `.board-title h1` 用 `clamp(...,vw,...)`（1536=19.2px、1280=14.72px、≤1100=12px）。**正文/导航字体不随视口缩放，也不会换行**，这是“缩放后字挤在一起”的次要原因。

## 7. 根因归类

1. **固定 px 网格 + 隐式 auto 列（首要）**：Dashboard `.board` 未声明列模板，`.hdr` 的 min-content 决定整页宽度；`overflow:hidden` 让问题从“横向滚动”变成“右侧直接消失”，同时骗过 scrollWidth 检查。
2. **min-width / 不可收缩的子项**：`.nav-tab{min-width:104px}` ×8、`.hdr-center` 无 `min-width:0`、`.clock{min-width:120px}`、表格 `th{white-space:nowrap}`、`.stat{nowrap}`。
3. **断点覆盖错位/死代码**：Dashboard 的 `1560` 在 `1780` 之前；两处 `.tabs .tab` 规则从未命中 TopNav 的 `.nav-tab`，导致 960 仍有 8 个标签。
4. **绝对/固定定位浮层**：Twin toast `position:fixed; top:16; z-index:200` 高于 `.hdr`，在顶栏上盖字；`position:fixed` 的 `.board` 又让文档级溢出检测失效。
5. **固定面板高度 + 固定 4 行**：短屏不按 `vh`/`min-height` 收缩，视频/控制/环境面板内容反向溢出并被 `overflow:hidden` 裁掉。
6. **字体不随缩放**：字号全部 px，只有标题用 vw；窄屏时没有降级字号或换行策略，靠 nowrap 硬撑。
7. **表格列宽建议值与实际内容冲突**：`操作` th 100px，但 6–8 个 26px 按钮 + 文字按钮实际 186–248px；`width` 只是建议，表格把列撑开，按钮内文字却仍按 26px 换行。

## 8. 最小修复建议（按影响排序）

> 只给最小改动；建议改完后按本报告的 5 个宽度复测，尤其是 960/1100/1280 和 540 高。

### P0-1 先切断“整页 1124px”（1–2 行，收益最大）

`web/src/pages/Dashboard.vue:1445`

```css
.board {
  grid-template-columns: minmax(0, 1fr);   /* 新增：禁止隐式 auto 列按 min-content 撑宽 */
}
.hdr, .subbar, .body { min-width: 0; }
```

效果：`.board/.hdr/.body` 宽度回到视口宽；960 时右栏从“仅 54px”恢复到完整 210px。注意：这还不能让顶栏 8 个 104px 标签塞进 960，需配合 P0-2。

### P0-2 顶栏导航在窄屏降密度（TopNav 自己加断点，约 6 行）

`web/src/components/TopNav.vue` 的 `<style scoped>` 末尾（`.caret` 规则之后）追加：

```css
@media (max-width: 1320px) {
  .nav-tab { min-width: 76px; padding: 5px 8px; font-size: 12.5px; }
}
@media (max-width: 1000px) {
  .nav-tab { min-width: 64px; padding: 4px 5px; font-size: 12px; }
}
```

并在 `Dashboard.vue:1817` 的响应式区加：

```css
@media (max-width: 1320px) { .board-title { display: none; } }  /* 8 个导航优先，标题让位 */
```

效果（按实测反推）：1280 时 `.hdr-center` min-content 从 1111 → 约 672，logo 恢复 150px；960 时约 576，8 个标签全部可见且不压 logo。
控制台布局共用 TopNav，960 的 3.4px 溢出同时消失。

### P0-3 修正 1240 的 4 列模板（1 行）

`web/src/pages/Dashboard.vue:1855`

```css
/* 原来：auto auto minmax(0,1fr) auto（3 个子项却 4 列） */
.hdr { grid-template-columns: auto minmax(0, 1fr) auto; }
```

效果：`.hdr-right` 不再落进 0 宽轨道；1100/960 不再出现 102px 的 header 重叠。

### P1-1 状态带：让左右两翼按内容占宽，时钟居中

`web/src/pages/Dashboard.vue:1591`

```css
@media (max-width: 1200px) {
  .subbar { grid-template-columns: auto minmax(0, 1fr) auto; }
  .clock { justify-self: center; }
}
```

效果：960 时左 510 + 中 189（时钟 120 居中）+ 右 201 + gap/padding = 891 < 960，不再压字；`.sb-right` 完整可见。若仍紧，可在 `≤1100` 隐藏 `.clock i`（日期）或把时钟移进 `.sb-right`。

### P1-2 Alarms 操作按钮改为内容自适应（最直接）

`web/src/styles/tokens.css:233`

```css
.act {
  width: auto; min-width: 26px; padding: 0 5px;
  white-space: nowrap;           /* 工单195 不再折 3 行 */
}
```

`web/src/pages/Alarms.vue:309` 把操作列从 `100px` 提到 `240px`（或给 `table` 套 `overflow-x:auto` 的容器）。只改 `.act` 已能让 `scrollHeight 38→22`，但列宽 100 会挤压其他列，建议同时加宽。

### P1-3 短屏（≤640 高）让左右栏内部滚动，而不是裁切

`web/src/pages/Dashboard.vue:1817` 后：

```css
@media (max-height: 640px) {
  .col.left, .col.right { overflow-y: auto; }
  .col.left > .t-panel.grow,
  .col.right > .t-panel.grow { flex: 0 0 120px; }  /* 面板保底 120，不再压到 54 */
  .embed-empty { padding: 4px; gap: 4px; }
  .embed-empty span { display: none; }              /* 短屏只留标题+按钮 */
}
```

效果：960×540 时视频内容不再反向溢出；控制/环境面板通过列内滚动可达。若不想滚动，可在 `max-height:620px` 直接折叠“热红外视频”面板。

### P2-1 去掉 Twin 的 onMounted toast / 把 toast 移出顶栏

- `web/src/pages/Twin.vue:886`：`compact` 模式不要弹（Dashboard 传了 `compact`）：
  ```ts
  if (!props.compact) toast('拖动旋转、滚轮缩放；机器人位姿每秒刷新并做插值', 'ok', 3500)
  ```
- 或 `web/src/components/ToastHost.vue:20`：`top: 104px`（顶栏 94px 之下），避免任何页面盖住导航。

### P2-2 Reports：KPI 与双列在窄屏的观感

`web/src/pages/Reports.vue:344/356`

```css
.kpis { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
@media (max-width: 1100px) {
  .cols { grid-template-columns: 1fr; }   /* 960 时两个 445 列变一列 902，阅读更顺 */
}
```

效果：10 张 KPI 不再 9+1；960 下双列不再各挤 445（但当前表格本身不溢出，此项优先级低）。

### P3 清理死断点 / 消息列宽

- `Dashboard.vue:1861`、`ConsoleLayout.vue:247` 的 `.tabs .tab` 永远不会命中，删掉或在 TopNav 内实现真正的折叠。
- Dashboard 消息表 1280 列宽 150（`Dashboard.vue:1966` 附近的 2/4 列 70/74px + 剩余空间）导致 302px 文本裁 152px；可把 `c-text` 列 `min-width:220px` 或降低 `th` 固定列宽。

## 9. 复测清单（建议改完后执行）

1. 1920/1536/1280/1100/960 五档，四页；重点断言：
   - `board.getBoundingClientRect().width === innerWidth`；
   - `.hdr-center.right <= .hdr-right.left`（无重叠）；
   - `.sb-left.right <= .clock.left`（无重叠）；
   - `.col.right.right <= innerWidth`；
   - `.act` 的 `scrollHeight <= clientHeight`；
   - `documentElement.scrollWidth <= clientWidth`。
2. 540 高时：`embed-empty` 子元素不越出父容器；`.ctrl-body.scrollWidth <= clientWidth`。
3. 顶栏：所有 `.nav-tab` 的 `right <= innerWidth`，`.logo.width >= 26`。

## 10. 附件

- 全部截图：`docs/screenshots/responsive/`（20 张基础 + 6 张 top/bottom 补充）
- 复现脚本：
  - `_diag/responsive_probe.py`（20 组测量 + 截图 + JSON）
  - `_diag/responsive_detail.py`（header 轨道、告警按钮、报表表格、960 溢出源）
  - `_diag/responsive_vertical.py`（Dashboard 短屏纵向裁切）
  - `_diag/responsive_toast.py`（toast 位置/时长/覆盖）
- 原始 JSON：`_diag/responsive-20261109.json`、`_diag/responsive-detail-20261109.json`

## 11. 局限

- 这是 **viewport 模拟**缩放的 CSS 像素尺寸，不等价于真实浏览器 Ctrl+缩放（真实缩放还会改 DPR/字体光栅化，但布局宽度与 CSS px 的关系一致）；未使用 msedge、未开有头窗口。
- 只测了 admin 角色、本机 mock 数据；数据量/告警条数变化会影响表格行高，但不改变列宽结论。
- Toast 是 3.5s 瞬态；截图在页面加载 1.8s 时拍摄，所以 Dashboard 的五张图里都能看到，不代表它常驻。
- 未修改任何业务代码或数据；未重启 5173/8000。
