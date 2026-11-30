# Claude Code 独立代码审查（GLM-5）— 防爆巡检平台前端

- 审查日期：2026-11-10
- 审查对象：`D:\Desktop\防爆机器人`（git 分支 `main`）
- 执行方式：本机 Claude Code CLI `claude -p`（非交互），模型 `glm-5`，API 走智谱 `open.bigmodel.cn/api/anthropic`
- CLI 版本：`2.1.318 (Claude Code)`
- 只读约束：`--allowedTools Read,Grep --disallowedTools Write,Edit,Bash`；两次调用的 `permission_denials` 均为 `0`，全程未写任何源码
- 超时策略：单次上限 10 分钟。首次把 9 个文件一次性交给它，跑到 11 分 30 秒仍未出结果，已按约定强制终止；随后拆成两批并行重跑：
  - 批次 A：`Dashboard.vue` → 680 s / 11 turns / $1.59
  - 批次 B：4 个页面 + 3 个 store + `client.ts` → 535 s / 11 turns / $1.21
- 核实方式：逐条回到源码读行号与上下文比对（不看它的结论，只看它给的 evidence），并对涉及后端字段/权限的条目查了 `server/` 对应实现

## 一、汇总

| 项 | 数量 |
| --- | --- |
| Claude 提交问题总数 | 17 |
| **确认（代码与后果均成立）** | **13** |
| 部分确认（代码成立，但结论/危害需修正） | 3 |
| **误报** | **1** |
| 核实中我另行发现（Claude 未报） | 5 |

按严重度：P1 6 条、P2 7 条（含 1 条部分确认）、P3 3 条（含 1 条部分确认）、P0 0 条。

> 说明：它给的 `line` 全部落在真实证据行上（无编造行号），`evidence` 与源码逐字一致。问题不在"编行号"，而在**有 1 条把结论下反了**（把子组件的副作用漏看了），以及 3 条"代码对、结论需修正"（其中 2 条高估了危害：所报代码路径当前触发不到）。

## 二、确认的问题清单（按严重度）

### P1

#### 1. 车体移动指令失败被完全吞掉，操作员无感知
- **文件**：`web/src/pages/Dashboard.vue:310`
- **证据**：`void api.move(Number(deviceId.value), body).catch(() => {})`
- **核实**：确认。`moveStart()`（296–314）在 `send()` 里每 100 ms 发一次速度指令，`.catch(() => {})` 把 403（写开关未开）、超时、适配器异常全部丢弃；同时 `moving.value = dir` 在发送**之前**就已置位，所以按钮一直高亮为"正在动"。现场看到的是"按住有高亮、车不动、也没有任何报错"。
- **改法**：去掉空 catch，失败时 toast 并复位 `moving`；连续失败达阈值时 `clearInterval(moveTimer)`。

#### 2. 松手"停止"指令失败被吞，属安全项
- **文件**：`web/src/pages/Dashboard.vue:320`
- **证据**：`void api.move(Number(deviceId.value), { forward: 0, left: 0, yaw: 0 }).catch(() => {})`
- **核实**：确认。这是 `moveEnd()` 的刹车报文，是全页唯一"松手必停"的兜底。它失败时 UI 已经先置 `moving=''`，看上去像停住了。
- **改法**：停止报文单独处理，失败必须显性告警（红色 toast + 顶部横幅），并保留 `moving` 直到确认下发成功。

#### 3. `canEditKey` 定义了但模板从未调用，按字段的编辑权限形同虚设
- **文件**：`web/src/pages/Settings.vue:74`
- **证据**：`function canEditKey(key: string): boolean {` / `if (auth.user?.role === 'safety') return key.startsWith('alarm.') || ...`
- **核实**：确认。全文件 `canEditKey` 只出现 1 次（第 74 行定义），模板里三个输入控件（`DarkSelect` / `textarea` / `input`，第 159–187 行）都没有 `:disabled`，保存按钮只判 `auth.canWrite`。也就是说：注释里写的"safety 只能改 alarm./notify./clock."**一行都没生效**。
- **额外核实**：后端 `server/app/api/v1/settings.py:113` 是 `require_roles("admin","sysadmin","secadmin","safety")`，**不按 key 限权**，所以 safety 角色实际能改包括 `ptz.*`、写开关在内的全部配置。前端这个未接线的函数是唯一的"按 key 限权"意图，等于全线缺失。
- **改法**：给每个输入加 `:disabled="!canEditKey(it.key)"`，并同步后端按 key 校验（只做前端仍可绕过）。

#### 4. `TaskRuns.load()` 只有 try/finally 没有 catch，失败被伪装成"没有数据"
- **文件**：`web/src/pages/TaskRuns.vue:71`
- **证据**：`total.value = res.total` / `} finally {` / `loading.value = false`
- **核实**：确认。`load()`（65–74）无 catch；`onMounted` 里 `await load()` 也没有 catch，异常只变成 unhandled rejection。`rows` 保持 `[]`，于是表格渲染第 279–283 行的空态："还没有执行记录。真机接入后，机器人回传的任务会自动出现在这里。" —— 接口 500/401 时用户看到的是"这台车还没跑过任务"。
- **改法**：补 catch，落 `error` ref 并在表格上方显示红色文案；401 已由 `client.ts` 全局兜底，其他错误必须显性化。

#### 5. `WorkOrders.load()` 同样无 catch，切筛选/刷新失败静默成"还没有工单"
- **文件**：`web/src/pages/WorkOrders.vue:56`
- **证据**：`total.value = res.total` / `} finally {` / `loading.value = false`
- **核实**：确认。同 #4。这里更容易误判：`@update:model-value="load"`（第 127 行）切状态时若请求失败，下拉框已经切到"已销号"、列表却空着，用户会以为"这个状态下没有工单"。
- **改法**：同 #4；另建议筛选失败时把 `status` 回滚到上一次成功值。

### P2

#### 6. "未确认告警数"同页两套口径：铃铛用被截断的列表，环形图用全量统计
- **文件**：`web/src/pages/Dashboard.vue:769`
- **证据**：`const total = s?.total ?? robot.alarms.length` / `const un = s?.unacked ?? unacked.value.length`
- **核实**：确认。`api.alarms()`（`web/src/api/index.ts:517-518`）固定 `limit=200`。环形图 `donut.unacked` 走 `alarmStats(7)` 的全量统计；而顶栏铃铛（第 999、1022 行）、`alarmUnacked/alarmAcked`（第 1269、1271 行）走 `robot.alarms`（≤200 条，且含 7 天以前的）。告警累计超过 200 条后，同一个屏幕上"未确认"会有两个不同数字。第 764 行注释显示"总数"这个坑已被 QA 修过，但只修了 `total`，`unacked/acked` 漏了。
- **改法**：铃铛与"今日任务状态 > 告警"统一改用 `stats7.unacked/acked`；或整体退回列表口径并删掉 `stats7` 分支。

#### 7. 换流弹窗把 go2rtc 地址写死在模板里
- **文件**：`web/src/pages/Dashboard.vue:1423`
- **证据**：`go2rtc 在 {{ '192.168.8.40:1984' }}，连不上时换流不可用；可用「改地址」绕过。`
- **核实**：确认（硬编码 IP:端口，连 `{{ }}` 都是无意义的）。换现场/换部署机后这句提示直接指错地址，而它恰好出现在"你连不上 go2rtc"的报错场景里，误导性最强。
- **改法**：由 `/videos/go2rtc-streams` 的返回或平台设置里带出实际地址。

#### 8. "服务器状态"恒显"已连接"，后端断了也照样绿
- **文件**：`web/src/pages/Dashboard.vue:1047`
- **证据**：`<div class="stat"><label>服务器状态</label><b class="green">已连接</b></div>`
- **核实**：确认，而且和同页 footer 自相矛盾：第 1435 行 `链路 {{ robot.online ? '正常' : '中断' }}` 是按真实值渲染的，第 1440 行却又写死 `通讯链路正常`。断线时页脚会同时出现"链路 中断"和"通讯链路正常"。`robot.wsConnected`、`lastError` 都已存在但这一块一个都没用。
- **改法**：按 `robot.wsConnected` / `robot.lastError` 显示"已连接/重连中/断开"并切 `green/red`；footer 第 1440 行同一逻辑。

#### 9. "接着跑"和"巡航"发的是同一个请求
- **文件**：`web/src/pages/TaskRuns.vue:152`
- **证据**：`const res = await api.startCruise(r.id, 0)`
- **核实**：确认。`api.startCruise`（`api/index.ts:412-414`）是 `body: fromSeq ? { from_seq: fromSeq } : {}`，传 `0` 走 falsy 分支 → body 为 `{}`，与"巡航"按钮 `api.startCruise(r.id)`（第 121 行）完全等价。按钮 title 写的是"从第一个失败的点继续，不重复已完成的点"（第 268 行），承诺的功能在客户端没有实现。
- **改法**：先取详情里首个 `status==='failed'` 的 `seq` 传进去；或把按钮文案改成实际行为。

#### 10. 能力矩阵写死 `1` 号车，与上方"机器人连接"表可能不是同一台
- **文件**：`web/src/pages/Settings.vue:108`
- **证据**：`caps.value = await api.capabilities(1)`
- **核实**：确认。同文件第 100 行用 `(await api.robots())[0]` 展示连接表、第 125 行 `api.probe(1)` 也是写死 1。而平台其它页面（Dashboard）用的是 `robot.deviceId`。多车环境下"连接表说的是 A 车、能力矩阵探测的是 1 号车"，且 `api.capabilities`/`probe` 的默认参数本身就是 `1`，很容易一直没人发现。
- **改法**：`loadCaps`/`probe` 都用 `robot.value?.id`（`loadRobot` 在 `loadCaps` 之前已 await 完成）。

#### 11. 列表 `limit: 50` 但页头显示"共 N 条"，超过 50 条时数字与行数对不上且无分页
- **文件**：`web/src/pages/TaskRuns.vue:68`
- **证据**：`const res = await api.taskRuns({ status: status.value, limit: 50 })`
- **核实**：确认。`total` 取自响应里的 `res.total`（服务端全量），表格只渲染 50 行，页面无分页控件。`WorkOrders` 也有同类隐患（`res.total` + 无 limit 时后端默认页大小，未在本次核实范围内确认默认值）。
- **改法**：加分页；或页头标注"显示前 50 条 / 共 N 条"。

### P3

#### 12. `.no-pad` 是 scoped 样式却要作用到子组件内部的 `.t-body`，规则永远不命中
- **文件**：`web/src/pages/Dashboard.vue:1743`
- **证据**：`.no-pad { padding: 6px !important; }`
- **核实**：确认。`no-pad` 是通过 `body-class="no-pad"` 传给 `ScadaPanel`，落在子组件内部的 `<div class="t-body" :class="bodyClass">`（`ScadaPanel.vue:37`）上，不是子组件根节点。父组件的 scoped 选择器只会给子组件**根节点**加 scope id，因此 `.no-pad[data-v-xxx]` 匹配不到它；`!important` 也救不了。`ScadaPanel.vue` 里也没有 `.no-pad` 定义，`.t-body` 始终吃 `padding: 10px 12px`（第 111 行）。两路视频面板一直是默认内边距。
- **改法**：改为 `:deep(.no-pad)`，或把该规则写进 `ScadaPanel.vue`。

#### 13. 派单期限写死 24 小时
- **文件**：`web/src/pages/WorkOrders.vue:63`
- **证据**：`await api.assignWorkOrder(o.id, { assignee_id: Number(userId), due_hours: 24 })`
- **核实**：确认（魔法值），但**不是缺陷级**：`critical` 工单也给 24 h，是否合理取决于现场 SLA 约定。平台已有 `settings` 配置体系（SLA 矩阵就是 json 类型配置），这里没接。
- **改法**：按 `o.level` 或设置里的 SLA 取值，别写死。

## 三、部分确认（代码成立，结论需修正）

| 编号 | 文件:行 | Claude 的结论 | 核实结果 |
| --- | --- | --- | --- |
| 14 | `Dashboard.vue:914` | 切车后 `points`/`mapMeta` 都不清 | **`points` 残留成立**：`onDevice`（232–263）只清了 `trail`、`mapError`，`loadMap` 成功时覆盖、失败时只写 `mapError`；无地图分支 `mapMeta` 会被置 `null`，但 `points` 保留旧车点位 → "巡检点位"面板（第 1344–1358 行）显示上一台车的点位并可点进地图。**`mapMeta` 不清**的说法在"无地图"分支不准确，只在 catch 分支成立。严重度维持 P2。 |
| 15 | `TaskRuns.vue:201` | `robot_id ?? 1` 会误取消 1 号车的任务 | **硬编码成立，危害不成立**：`takeover()`（200–210）在整个文件里**从未被模板引用**（无 `@click="takeover"`），是死代码，当前触发不了误取消。若将来接线，这个 `?? 1` 就是真实隐患。建议连同死代码一起处理，或接线时必须去掉默认值。 |
| 16 | `Dashboard.vue:664` | `left * 3` 每点 3 分钟是硬编码魔法值 | **代码成立但当前不可达**：`runEta` 依赖 `r.steps`/`r.ok`，而 `RunRow`（620 行）写的是 `steps`，后端 `/task-runs` 列表返回的字段是 `step_count`（`server/app/api/v1/task_runs.py:135`），`TaskRuns.vue:23` 用的也是 `step_count`。所以 `r.steps` 恒为 `undefined`，`runEta` **永远返回 `'—'`**，"预估剩余"这一行整行是废的（这才是真问题，见第五节 #17）。`* 3` 目前是死数字。 |

## 四、误报

| 编号 | 文件:行 | Claude 的结论 | 为什么不成立 |
| --- | --- | --- | --- |
| 17 | `Dashboard.vue:945` | `onMounted` 只调 `robot.start()`，从不调 `startWs`/`setDevice`，所以 200 ms 位姿 WS 不启动，位姿只能 1 s 一跳 | **结论反了**。`viewMode` 默认就是 `'3d'`（第 745 行 `ref<'2d' \| '3d'>('3d')`），模板第 1199 行 `v-if="viewMode === '3d'"` 因此首屏就渲染 `<Twin>`，而 `Twin.vue:874-875` 的 `onMounted` 第一句就是 `robot.startWs()`。所以 WS 实际是启动的，页面上"WS 200ms / 轮询 1s"的指示（`Twin.vue:914`）也确实是 200 ms。它只看了 Dashboard 一个文件就下了全局结论。<br>**但它的观察有价值**：Dashboard 自身的轮询与位姿源靠子组件副作用启动，切到 2D 后 `Twin` 卸载而 `stopWs` 故意不调（`Twin.vue:891` 注释），链路是隐式的、时序敏感的。若要修，应在 `onMounted` 显式 `robot.startWs()`，而不是依赖 `<Twin>` 挂载。 |

## 五、核实过程中我另行发现（Claude 未报，均为源码确认）

1. **`Dashboard.vue:660-665` 任务"预估剩余"恒为 `—`**：字段名 `steps` 与后端 `step_count` 不符（见第三节 #16）。整行 UI 失效，且不会报错。
2. **`Dashboard.vue:323-329` `stopMoveTimer()` 里顺手清了 `ptzTimer`**：函数名叫 stop move，第 324 行 `window.clearInterval(ptzTimer)` 把云台长按的连发定时器也一起清了。按住云台方向键期间点一下车体"停"，云台会在下一次 `ptzHoldEnd` 前就停止连发（表现为"云台自己停了"）。`ptzHoldEnd`（77–80）和 `moveEnd`（316–321）各自管自己的定时器才对。
3. **`Settings.vue:149` + 后端 `settings.py:113` 角色白名单不一致**：前端保存按钮条件是 `auth.canWrite`（`admin|safety|operator`，见 `stores/auth.ts:12`），后端 `update_settings` 只允许 `admin|sysadmin|secadmin|safety`——**`operator` 能点"保存配置"，但必然 403**。用户看到的是"点了保存、红了、不知道为啥"。
4. **`TaskRuns.vue:200-210 takeover()` 是死代码**：定义了"人工接管"（取消该车全部运行中任务）却没有任何入口，且带 `?? 1` 默认值。要么接线，要么删掉。
5. **`Dashboard.vue:572-575` 的 `located` computed 是死代码，且与 `locBanner` 判定不同**：computed 用 `st.located ?? st.Location`（兼容 X30 的 `Location` 字段），`locBanner`（720–731）只认 `st.located`；模板只用了 `locBanner`。`located` 这个 computed 从未被引用。仅 `deeprobotics` 适配器提供 `located`（`server/app/adapters/deeprobotics/adapter.py:79`），一旦换到不提供该字段的适配器，顶部会常驻"定位状态未知"而非"正常"。属 P3 口径隐患。

## 六、审查覆盖与局限

- 已覆盖：`Dashboard.vue`（含模板与全部 CSS）、`Cameras.vue`、`Settings.vue`、`TaskRuns.vue`、`WorkOrders.vue`、`stores/robot.ts`、`stores/lock.ts`、`stores/auth.ts`、`api/client.ts`。
- 未覆盖（不在本次范围，仅在被引用时读过）：`Twin.vue`、`MapCanvas.vue`、`VideoBox.vue`、`ScadaPanel.vue`、`stores/platform.ts`、`composables/*`、`api/index.ts`（作为交叉验证材料读过关键片段）。
- 局限：
  - 无运行时验证 —— 结论均来自静态阅读，未启动服务、未点页面。像"operator 保存必 403"是基于角色字符串与装饰器比对得出，未实测。
  - `Dashboard.vue` 里大量 `.h-msg`、`.msg-split`、`.msg-main`、`.msg-side`、`.ms-*`、`.loc-banner`、`.tbl`、`.stick`、`.ctr-empty` 等样式在模板中已无对应元素（模板改用 `.rt` / `.rt-*`、`.loc-chip`），属大段死 CSS。这类"不报错但没人用"的垃圾未计入问题清单（不属本次 6 类），仅记录在此。
  - 响应式只做了 CSS 静态审查，未在 1366/1440/1920 实机缩放验证；Claude 本批未提交任何 F 类（CSS 明显错误）条目，我也未在本范围文件里找到"一眼错"级别的溢出。
  - 首次超时的整包调用（9 文件一次喂入）未产出结果，其成本 $0.05 左右的空跑未计入上表。

## 附录：Claude 原始输出（原样保留）

### 批次 A（`Dashboard.vue`，9 条）

> 格式违规说明：这一批它没有按"只输出 JSON 数组"的要求执行，开头加了一段中文结论、并用 ```json 围栏包裹。下面只保留围栏内的数组原文。

```json
[{"file":"web/src/pages/Dashboard.vue","line":320,"severity":"P1","title":"松手停止指令 api.move({forward:0,left:0,yaw:0}).catch(()=>{}) 被静默丢弃，停止失败操作员无感知（安全相关）","evidence":"  void api.move(Number(deviceId.value), { forward: 0, left: 0, yaw: 0 }).catch(() => {})","fix":"停止指令失败必须 toast 告警并复位 moving，不能 .catch(()=>{}) 静默吞；防爆机器人停止不可靠属安全隐患"},
{"file":"web/src/pages/Dashboard.vue","line":310,"severity":"P1","title":"按住移动时 api.move 指令 .catch(()=>{}) 静默丢弃，且 moving 在下发前就置位，失败也无反馈","evidence":"    void api.move(Number(deviceId.value), body).catch(() => {})","fix":"去掉 .catch(()=>{})，失败时 toast 告警；连续失败达到阈值后 clearInterval(moveTimer)、复位 moving，避免按钮一直亮着却没在动"},
{"file":"web/src/pages/Dashboard.vue","line":945,"severity":"P2","title":"首次挂载只调 robot.start()（HTTP 1s 轮询），从不调 startWs/setDevice，200ms 位姿 WS 不会启动，机器人位姿只能 1s 一跳","evidence":"  robot.start()\n  // 从其它页面切回来时，下拉框要跟 store 里的当前设备一致，别显示 1 号却看的是别的车\n  deviceId.value = String(robot.deviceId || 1)","fix":"onMounted 在 robot.start() 之后补 robot.startWs()（或 robot.setDevice(robot.deviceId)），让位姿 WS 随首屏建立；否则 store 里为防瞬移做的 WS 一直在睡"},
{"file":"web/src/pages/Dashboard.vue","line":914,"severity":"P2","title":"切车后 loadMap 在无地图/加载失败时只清 mapError，不清 points/mapMeta，新车面板仍显示上一台车的点位与地图","evidence":"    mapMeta.value = meta\n    if (meta) points.value = (await api.navPoints(Number(deviceId.value) || 1, meta.name, '')).points","fix":"onDevice 切车时（或 loadMap 开头）先 points.value=[]; mapMeta.value=null 再加载；catch 分支和无 meta 分支也要清空，不能只设 mapError"},
{"file":"web/src/pages/Dashboard.vue","line":769,"severity":"P2","title":"「未确认告警数」口径不一致：环形图用 stats7 全量统计（已规避 limit=200 截断），顶栏铃铛与告警区块仍用被截断的 robot.alarms 列表","evidence":"  const total = s?.total ?? robot.alarms.length\n  const un = s?.unacked ?? unacked.value.length\n  const ac = s?.acked ?? acked.value.length","fix":"铃铛(unacked.length)与「今日任务状态>告警」(alarmUnacked/alarmAcked)统一改用 stats7 的 unacked/acked；或全部退回 robot.alarms 并删掉 donut 的 stats7 分支，同页同口径"},
{"file":"web/src/pages/Dashboard.vue","line":1423,"severity":"P2","title":"换流弹窗把 go2rtc 地址写死成 192.168.8.40:1984，换环境/换部署即错误","evidence":"            go2rtc 在 {{ '192.168.8.40:1984' }}，连不上时换流不可用；可用「改地址」绕过。","fix":"从 settings 或后端 /videos/go2rtc-streams 返回值里取实际 go2rtc 地址渲染，不要把 IP:端口写进模板"},
{"file":"web/src/pages/Dashboard.vue","line":1047,"severity":"P2","title":"「服务器状态」恒显「已连接」，不随 robot.online/wsConnected/lastError 变化，后端断线时仍误导用户","evidence":"        <div class=\"stat\"><label>服务器状态</label><b class=\"green\">已连接</b></div>","fix":"改为根据 robot.wsConnected 与 robot.lastError 动态显示「已连接/断开/重连中」并切换 green/red 类"},
{"file":"web/src/pages/Dashboard.vue","line":664,"severity":"P3","title":"任务预估剩余用「每点 3 分钟」硬编码系数，与真实巡检节拍无关，可能严重偏差","evidence":"  return left ? `${left} 个点位（约 ${left * 3} 分钟）` : '收尾中'","fix":"用后端任务返回的预计耗时，或按车型/任务配置的每点耗时计算，不要写死 *3"},
{"file":"web/src/pages/Dashboard.vue","line":1743,"severity":"P3","title":".no-pad 是 Dashboard scoped 样式却作用于子组件 ScadaPanel 内部 .t-body，未加 :deep 永远匹配不到，6px 内边距不生效","evidence":".no-pad { padding: 6px !important; }","fix":"改成 :deep(.no-pad) 或把 .no-pad 规则移进 ScadaPanel.vue；否则视频面板一直用默认 10px 12px 内边距"}]
```

### 批次 B（页面 + store + client，8 条）

```json
[{"file":"web/src/pages/Settings.vue","line":74,"severity":"P1","title":"canEditKey 定义了却从未在模板调用，per-field 编辑权限形同虚设","evidence":"function canEditKey(key: string): boolean {\n  if (auth.user?.role === 'admin') return true\n  if (auth.user?.role === 'safety') return key.startsWith('alarm.') || key.startsWith('notify.') || key.startsWith('clock.')","fix":"在每个输入控件（DarkSelect/textarea/input）上加 :disabled=\"!canEditKey(it.key)\"，否则 safety 角色能改 alarm./notify./clock. 以外的设置，权限分级不生效"},
{"file":"web/src/pages/TaskRuns.vue","line":71,"severity":"P1","title":"load() 只有 try/finally 没有 catch，taskRuns 失败时静默抛错，页面显示'还没有执行记录'而非报错","evidence":"    total.value = res.total\n  } finally {\n    loading.value = false","fix":"补 catch，失败时 toast 报错或写入 error 文案并展示，不要让请求失败被'还没有执行记录'的空状态掩盖"},
{"file":"web/src/pages/WorkOrders.vue","line":56,"severity":"P1","title":"load() 只有 try/finally 没有 catch，workOrders 失败时不报错，页面显示'还没有工单'","evidence":"    total.value = res.total\n  } finally {\n    loading.value = false","fix":"补 catch，失败时 toast 报错或展示 error 文案；现状是 status 切换/刷新失败都静默成'还没有工单'"},
{"file":"web/src/pages/TaskRuns.vue","line":152,"severity":"P2","title":"'接着跑'调用 startCruise(r.id, 0)，fromSeq=0 经 api 三元判断后 body 为空，与'巡航'startCruise(r.id) 完全相同；'从失败点续跑'未在客户端实现","evidence":"    const res = await api.startCruise(r.id, 0)","fix":"若要'接着跑'从失败点续跑，需查出首个失败 step 的 seq(>0) 传入 startCruise(r.id, failedSeq)，api 才会带 from_seq；否则两个按钮发同样的请求，'接着跑'只是'巡航'的重复"},
{"file":"web/src/pages/TaskRuns.vue","line":201,"severity":"P1","title":"takeover 在 robot_id 为 null 时回落到写死的 robot 1，可能取消错误机器人的运行中任务","evidence":"  const rid = r.robot_id ?? 1","fix":"robot_id 为空应阻止接管并 toast'该任务未绑定机器人'，不要默认取 1 号车——takeover 是取消任务的危险操作，盯错车会写坏状态"},
{"file":"web/src/pages/Settings.vue","line":108,"severity":"P2","title":"能力矩阵写死 api.capabilities(1)/probe(1)，与连接表 robots()[0] 不是同一台车时口径不一致","evidence":"    caps.value = await api.capabilities(1)","fix":"用 robot.value?.id 替代写死的 1（loadRobot 已在 loadCaps 前 await 完成），loadCaps 与 probe 都改，保证能力矩阵与连接表是同一台车"},
{"file":"web/src/pages/TaskRuns.vue","line":68,"severity":"P2","title":"列表请求 limit:50 但页头显示'共 {{ total }} 条'，total>50 时可见条数与统计总数对不上且无分页","evidence":"    const res = await api.taskRuns({ status: status.value, limit: 50 })","fix":"要么去掉 limit 取全量，要么加分页控件并在页头标注'显示前 50 条'，避免'共 N 条'与表格实际行数不一致"},
{"file":"web/src/pages/WorkOrders.vue","line":63,"severity":"P3","title":"派单写死 due_hours: 24，所有工单（含紧急）一律 24h 期限，未按等级区分","evidence":"    await api.assignWorkOrder(o.id, { assignee_id: Number(userId), due_hours: 24 })","fix":"按工单等级取不同 due_hours（如 critical 4h、warn 24h），或从平台设置 Schema 读取，不要把期限硬编码成 24"}]
```
