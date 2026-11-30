# 全按钮深度审计报告（本机 5173）

- 日期：2026-11-10（Asia/Shanghai）
- 目标：`http://127.0.0.1:5173`（仅本机；未触碰 8099，未重启 8000/5173）
- 浏览器：Playwright Chromium headless（`chromium-1243/chrome-win64`），1440×900
- 审计账号：`admin`（UI 登录，JWT cookie）
- 开始/结束：2026-11-10T12:23:28+0800 / 2026-11-10T12:31:32+0800

## 一、汇总

| 指标 | 数值 |
|---|---|
| 路由数 | 44 |
| 可见按钮/链接实例总数 | 1120 |
| 去重后按钮/链接数 | 255 |
| 安全按钮点击次数 | 52 |
| **疑似死按钮** | **9** |
| 点击失败（元素不可点/定位失败） | 0 |
| 危险按钮（静态检查，未点击） | 48 |
| 安全类按钮中处于 disabled（未点击） | 4 |
| 未分类按钮/导航链接（未点击） | 149 |
| 报错数（pageerror + console error + 4xx + 请求失败） | 0 |
| 其中 /login 未登录态预期 401（4 个请求 + 4 条 console，不计入） | 8 |

> 判定口径：安全按钮用真实鼠标（`page.mouse` 按下/抬起）点击；点击前先悬停并静置 800ms 学习本页「活元素」（时钟、轮询数值等），点击后 1.5s 内 **DOM 文本无变化 + 无新网络请求 + URL 未变 + 无 toast + 无弹窗 + 无 loading 态切换**，才判为死按钮。后台轮询请求（如 `/api/v1/robots/1/status` 1 次/秒）已从网络证据中剔除，仅在「同一轮询 key 在 0.6s 内叠加出现」时计为点击触发。

## 二、覆盖说明

- 44 条路由全部打开并停留 2s，采集 pageerror / console error / 失败请求 / 截图。
- 页面内可见 button/link 共 1120 个实例（去重 255 个）；其中命中「安全可点」白名单并真实点击 52 次，命中「危险不点」黑名单 48 个（仅静态检查），其余 149 个为导航/菜单/Tab/行内图标等未分类项（未点击）。
- 有 17 条路由没有任何命中白名单的按钮（页面为只读大屏或只有危险/未分类操作）：`/login`、`/dashboard`、`/`、`/robot-status`、`/map`、`/env`、`/task-templates`、`/reports`、`/env-device`、`/sensor-gateways`、`/record/plan`、`/keys`、`/device-keys`、`/m/check`、`/m/work-order`、`/m/task/2`、`/m/wo/192`。
- 点击采用 `page.mouse.move/down/up`（真实鼠标事件），每次点击前悬停 800ms 取基线、点击后 1.5s 采样 3 次（约 0.35/0.9/1.5s）。

## 三、死按钮清单

| # | 路由 | 按钮 | 证据 | 截图 |
|---|---|---|---|---|
| 1 | `/tasks` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.96s | `docs/screenshots/audit-buttons/dead-tasks-02-重置.png` |
| 2 | `/points` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.77s | `docs/screenshots/audit-buttons/dead-points-02-重置.png` |
| 3 | `/alarms` | 重置 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时1.83s；复核：唯一网络证据为后台轮询，源码 reset() 不重查 | —（复核纠正，无截图） |
| 4 | `/history` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.29s | `docs/screenshots/audit-buttons/dead-history-01-重置.png` |
| 5 | `/history/tasks` | 重置 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时2.11s；复核：唯一网络证据为后台轮询，源码 reset() 不重查 | —（复核纠正，无截图） |
| 6 | `/history/alarms` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.33s | `docs/screenshots/audit-buttons/dead-history-alarms-01-重置.png` |
| 7 | `/reports/print` | 关闭 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.86s | `docs/screenshots/audit-buttons/dead-reports-print-01-关闭.png` |
| 8 | `/cameras` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.06s | `docs/screenshots/audit-buttons/dead-cameras-02-重置.png` |
| 9 | `/record/playback` | 重置 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.81s | `docs/screenshots/audit-buttons/dead-record-playback-02-重置.png` |

### 死按钮研判（对照源码）

- `/tasks` / **重置**：`reset()` 只清空 keyword/stateFilter/loopFilter 与页码，**不调用 reload()**；默认无筛选时没有任何可见变化。
- `/points` / **重置**：模板内联 `keyword = ''`，不触发查询；默认态无变化。
- `/alarms` / **重置**：`reset()` 只清空 keyword/level/ack 与页码，**不调用 reload()**；即使已筛选，重置后也要再点「查询」才会刷新列表。
- `/history` / **重置**：`reset()` 只清空 keyword/from/to，**不调用 loadTasks()**；列表不会随重置刷新。
- `/history/tasks` / **重置**：同 History.vue：`reset()` 只清空 keyword/from/to，不重新查询。
- `/history/alarms` / **重置**：同 History.vue：`reset()` 只清空 keyword/from/to，不重新查询。
- `/reports/print` / **关闭**：`close()` 调用 `window.close()`；该页通常由脚本/新窗口打开，普通标签页会被浏览器拦截，表现为无反应。
- `/cameras` / **重置**：模板内联 `keyword = ''; groupFilter = ''`，不触发 reload；默认态无变化。
- `/record/playback` / **重置**：`videoId=''; date=''` 直接清空，不触发查询或回放刷新。

> 其中 2 个死按钮（`/alarms`、`/history/tasks` 的「重置」）在线判定时被后台 6s 轮询（`GET /api/v1/alarms?limit=200`）误判为「有网络请求」，已按轮询基线与源码复核纠正。


## 四、报错清单

**0 条**：44 条路由加载 + 52 次点击过程中，未捕获 pageerror / console error / 非预期 4xx / 请求失败。

已排除的预期噪声（`/login` 未登录态主动探测 `/auth/me`、`/settings`）：

| 路由 | 类型 | 详情 |
|---|---|---|
| `/login` | console | Failed to load resource: the server responded with a status of 401 (Unauthorized) |
| `/login` | console | Failed to load resource: the server responded with a status of 401 (Unauthorized) |
| `/login` | console | Failed to load resource: the server responded with a status of 401 (Unauthorized) |
| `/login` | console | Failed to load resource: the server responded with a status of 401 (Unauthorized) |
| `/login` | HTTP 401 | GET /api/v1/auth/me |
| `/login` | HTTP 401 | GET /api/v1/settings |
| `/login` | HTTP 401 | GET /api/v1/auth/me |
| `/login` | HTTP 401 | GET /api/v1/auth/me |

## 五、危险按钮静态检查（未点击）

共 48 个危险按钮，其中：`@click` 绑定缺失 3 个；无 `title` 说明 24 个；处于 disabled 10 个（disabled 且有 title 说明 = 合规的不可用态）。

| 路由 | 按钮 | @click | disabled | title | 判定 |
|---|---|---|---|---|---|
| `/map` | 导入 | 有 | 否 | — | 危险·已拦截 |
| `/map` | 新增点位 | 有 | 是 | 机器人地图只读，先导入平台地图 | ✅ 禁用+说明 |
| `/map` | 退出打点 | 有 | 是 | — | ⚠ 禁用但无说明 |
| `/video` | 测试连通 | 有 | 否 | — | 危险·已拦截 |
| `/room` | 测试连通 | 有 | 否 | — | 危险·已拦截 |
| `/tasks` | ▶ | 有 | 否 | 下发任务（未开放） | 危险·已拦截 |
| `/tasks` | ■ | 有 | 否 | 取消任务（未开放） | 危险·已拦截 |
| `/tasks` | 下发 | 有 | 否 | — | 危险·已拦截 |
| `/tasks` | 暂停 | 有 | 否 | — | 危险·已拦截 |
| `/tasks` | 继续 | 有 | 否 | — | 危险·已拦截 |
| `/tasks` | 取消当前任务 | 有 | 否 | — | 危险·已拦截 |
| `/task-templates` | 下发 | 无 | 是 | 下发需要机器人写权限：等真机联调 + 现场授权后开放 | ✅ 禁用+说明 |
| `/task-templates` | 复制 | 有 | 否 | 复制一份，改两个点就是新路线 | 危险·已拦截 |
| `/task-templates` | 🗑 | 有 | 否 | 删除 | 危险·已拦截 |
| `/task-runs` | 报告 | 有 | 否 | 导出这趟巡检的 xlsx 报告 | 危险·已拦截 |
| `/task-runs` | 单点下发 | 有 | 否 | — | 危险·已拦截 |
| `/task-runs` | 接着跑 | 有 | 否 | 从第一个失败的点继续，不重复已完成的点 | 危险·已拦截 |
| `/points` | 同步到机器人 | 无 | 是 | 点位下发要等真机联调 + 现场授权 | ✅ 禁用+说明 |
| `/inspection` | 生成任务 | 有 | 否 | — | 危险·已拦截 |
| `/inspection` | 删除 | 有 | 否 | — | 危险·已拦截 |
| `/alarms` | 导出 CSV | 有 | 否 | — | 危险·已拦截 |
| `/alarms` | ✓ | 有 | 否 | 确认告警 | 危险·已拦截 |
| `/work-orders` | 📱 | 有 | 否 | 复制手机处理链接 | 危险·已拦截 |
| `/history` | 导出 CSV | 有 | 否 | — | 危险·已拦截 |
| `/history/tasks` | 导出 CSV | 有 | 否 | — | 危险·已拦截 |
| `/history/alarms` | 导出 CSV | 有 | 否 | — | 危险·已拦截 |
| `/reports` | 导出 Excel | a[href] | 否 | — | 危险·已拦截 |
| `/robots` | ⇄ | 有 | 否 | 测试连接（端口） | 危险·已拦截 |
| `/robots` | 🗑 | 有 | 是 | 删除 | ✅ 禁用+说明 |
| `/peripherals` | 停用 | 有 | 否 | — | 危险·已拦截 |
| `/peripherals` | 删除 | 有 | 否 | — | 危险·已拦截 |
| `/cameras` | ⚡ | 有 | 否 | 一键注册到 go2rtc（实时播放） | 危险·已拦截 |
| `/cameras` | ⇄ | 有 | 否 | 测试连通性 | 危险·已拦截 |
| `/cameras` | ⏸ | 有 | 否 | 停用 | 危险·已拦截 |
| `/cameras` | 🗑 | 有 | 否 | 删除 | 危险·已拦截 |
| `/sensor-gateways` | 测试 | 有 | 否 | — | 危险·已拦截 |
| `/record/plan` | 开始录制 | 有 | 否 | — | 危险·已拦截 |
| `/record/plan` | 停止 | 有 | 是 | — | ⚠ 禁用但无说明 |
| `/record/playback` | 清空该相机录像 | 有 | 是 | 删除这个摄像头的全部录像段 | ✅ 禁用+说明 |
| `/record/playback` | 🗑 | 有 | 否 | 删除 | 危险·已拦截 |
| `/messages` | 全部标为已读 | 有 | 否 | — | 危险·已拦截 |
| `/users` | ⚿ | 有 | 否 | 重置密码 | 危险·已拦截 |
| `/users` | ⏸ | 有 | 是 | 停用 | ✅ 禁用+说明 |
| `/users` | 🗑 | 有 | 是 | 删除账号 | ✅ 禁用+说明 |
| `/settings` | 保存配置 | 有 | 是 | — | ⚠ 禁用但无说明 |
| `/notify` | 测试 | 有 | 否 | — | 危险·已拦截 |
| `/notify` | ⏸ | 有 | 否 | 启用/停用 | 危险·已拦截 |
| `/notify` | 🗑 | 有 | 否 | 删除 | 危险·已拦截 |

## 六、表单校验抽查（只填/不提交，必填留空触发校验）

| 路由 | 打开的弹窗 | 输入框 | 提交按钮状态 | 结果 | 证据 | 截图 |
|---|---|---|---|---|---|---|
| `/users` | 新建账号 | 2 | disabled | 必填为空时提交按钮 disabled（阻止提交） | — | `docs/screenshots/audit-buttons/form-users.png` |
| `/cameras` | 新增视频源 | 4 | 可点击 | 出现校验提示 | 名称和视频流地址必填 | `docs/screenshots/audit-buttons/form-cameras.png` |
| `/notify` | 新增通道 | 4 | 可点击 | 出现校验提示 | 名称必填 | `docs/screenshots/audit-buttons/form-notify.png` |
| `/task-templates` | 新建模板 | 2 | 可点击 | 出现校验提示 | 模板名称必填 | `docs/screenshots/audit-buttons/form-task-templates.png` |
| `/sensor-gateways` | 新增网关 | 7 | 可点击 | 出现校验提示 | 名称和地址必填 | `docs/screenshots/audit-buttons/form-sensor-gateways.png` |

> 说明：只点一次提交以触发必填校验，不填完整字段、不完成创建；如某表单提交按钮在必填为空时即 disabled，记录为「阻止提交」，不强行绕过。

## 七、数据库备份与恢复

- 审计前备份（sqlite online backup API，含 WAL）：`D:\Desktop\防爆机器人\server\data\backups\app-audit-buttons-20261110-122328-pre.db`（38428672 字节）
- 审计期间业务表行数无变化（22 张表对比），未触发整库恢复；日志表变化：`operation_log` 1719→1720（均为审计登录 `auth.login` 产生的操作审计行，不属业务测试数据，未回滚以免截断审计日志链）；备份仍保留：`D:\Desktop\防爆机器人\server\data\backups\app-audit-buttons-20261110-122328-pre.db`。

## 八、截图

目录：`docs/screenshots/audit-buttons/`，共 56 张：44 条路由整屏截图 + 7 张死按钮红框证据 + 5 张表单校验截图。

关键证据：

- `docs/screenshots/audit-buttons/dead-cameras-02-重置.png`
- `docs/screenshots/audit-buttons/dead-history-01-重置.png`
- `docs/screenshots/audit-buttons/dead-history-alarms-01-重置.png`
- `docs/screenshots/audit-buttons/dead-points-02-重置.png`
- `docs/screenshots/audit-buttons/dead-record-playback-02-重置.png`
- `docs/screenshots/audit-buttons/dead-reports-print-01-关闭.png`
- `docs/screenshots/audit-buttons/dead-tasks-02-重置.png`

## 九、附录：逐路由明细

### `/login` — 登录页

- HTTP 200；加载 5.13s；最终 URL `http://127.0.0.1:5173/login?expired=1`；按钮/链接 1 个（去重 1）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 登 录 | 未分类/导航·未点击 | 未匹配安全词 |

### `/dashboard` — 驾驶舱首页

- HTTP 200；加载 5.48s；最终 URL `http://127.0.0.1:5173/dashboard`；按钮/链接 40 个（去重 24）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 默认场站 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| JCROB-01 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 锁定屏幕 | 未分类/导航·未点击 | 未匹配安全词 |
| 告警：0 条未确认 | 未分类/导航·未点击 | 未匹配安全词 |
| 消息中心 | 未分类/导航·未点击 | 未匹配安全词 |
| 状态未知 | 未分类/导航·未点击 | 未匹配安全词 |
| 更换地址 | 未分类/导航·未点击 | 未匹配安全词 |
| 换流 | 未分类/导航·未点击 | 未匹配安全词 |
| … | 其余 16 个未分类项 | 见 JSON |

### `/` — 根路径重定向

- HTTP 200；加载 7.84s；最终 URL `http://127.0.0.1:5173/robot-status`；按钮/链接 10 个（去重 0）

本页无内容区按钮/链接。

### `/robot-status` — 机器人状态

- HTTP 200；加载 3.0s；最终 URL `http://127.0.0.1:5173/robot-status`；按钮/链接 10 个（去重 0）

本页无内容区按钮/链接。

### `/map` — 地图监控

- HTTP 200；加载 3.89s；最终 URL `http://127.0.0.1:5173/map`；按钮/链接 18 个（去重 8）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 导入 | 危险·未点击 | @click=有；disabled=否；title=— |
| 新增点位 | 危险·未点击 | @click=有；disabled=是；title=机器人地图只读，先导入平台地图 |
| 退出打点 | 危险·未点击 | @click=有；disabled=是；title=— |
| map1 camera · 0.050 m/px | 未分类/导航·未点击 | 未匹配安全词 |
| X30场站-jueying实图 1F · 0 草稿 | 未分类/导航·未点击 | 未匹配安全词 |
| X30场站-当前图 1F · 0 草稿 | 未分类/导航·未点击 | 未匹配安全词 |
| X30场站-1F 1F · 0 草稿 | 未分类/导航·未点击 | 未匹配安全词 |
| 泰安厂区-1F 1F · 6 草稿 | 未分类/导航·未点击 | 未匹配安全词 |

### `/twin` — 三维孪生

- HTTP 200；加载 6.15s；最终 URL `http://127.0.0.1:5173/twin`；按钮/链接 13 个（去重 3）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast1; 弹窗0; 耗时1.84s；toast：已加载 1551 个历史点，共 4495.1 米；请求：['GET /api/v1/telemetry/poses?hours=24&points=1200&robot_id=1', 'GET /api/v1/alarms?limit=200'] |
| 复位视角 | 未分类/导航·未点击 | 未匹配安全词 |
| 播放 | 未分类/导航·未点击 | 未匹配安全词 |

### `/video` — 视频监控

- HTTP 200；加载 3.48s；最终 URL `http://127.0.0.1:5173/video`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新列表 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时1.75s；请求：['GET /api/v1/videos'] |
| 测试连通 | 危险·未点击 | @click=有；disabled=否；title=— |
| 充电房-可见光 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| ⚙ 摄像头配置 | 未分类/导航·未点击 | 未匹配安全词 |
| 去管理视频源 | 未分类/导航·未点击 | 导航链接 |

### `/room` — 充电房监控

- HTTP 200；加载 2.95s；最终 URL `http://127.0.0.1:5173/room`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新列表 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; 耗时2.05s；请求：['GET /api/v1/alarms?limit=200', 'GET /api/v1/videos'] |
| 测试连通 | 危险·未点击 | @click=有；disabled=否；title=— |
| 充电房-可见光 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| ⚙ 摄像头配置 | 未分类/导航·未点击 | 未匹配安全词 |
| 去管理视频源 | 未分类/导航·未点击 | 导航链接 |

### `/env` — 环境监测

- HTTP 200；加载 3.85s；最终 URL `http://127.0.0.1:5173/env`；按钮/链接 11 个（去重 1）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 去标定传感器 | 未分类/导航·未点击 | 导航链接 |

### `/tasks` — 任务管理

- HTTP 200；加载 2.65s；最终 URL `http://127.0.0.1:5173/tasks`；按钮/链接 28 个（去重 14）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.04s；请求：['GET /api/v1/robots/1/tasks', 'GET /api/v1/alarms?limit=200'] |
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.96s |
| ☰ | 正常 | 文本变更6; 网络0; URL不变; toast0; 弹窗1; 弹窗标题「任务详情 任务名	夜巡路线A 状态	已完成 任务 ID	47」; 耗时1.74s；文本：['+任务详情', '+任务名'] |
| 上一页 | 禁用（未点击） | 按钮 disabled |
| 下一页 | 禁用（未点击） | 按钮 disabled |
| ▶ | 危险·未点击 | @click=有；disabled=否；title=下发任务（未开放） |
| ■ | 危险·未点击 | @click=有；disabled=否；title=取消任务（未开放） |
| 下发 | 危险·未点击 | @click=有；disabled=否；title=— |
| 暂停 | 危险·未点击 | @click=有；disabled=否；title=— |
| 继续 | 危险·未点击 | @click=有；disabled=否；title=— |
| 取消当前任务 | 危险·未点击 | @click=有；disabled=否；title=— |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 新建任务 | 未分类/导航·未点击 | 未匹配安全词 |
| 1 | 未分类/导航·未点击 | 未匹配安全词 |

### `/task-templates` — 任务模板

- HTTP 200；加载 2.75s；最终 URL `http://127.0.0.1:5173/task-templates`；按钮/链接 47 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 下发 | 危险·未点击 | @click=无；disabled=是；title=下发需要机器人写权限：等真机联调 + 现场授权后开放 |
| 复制 | 危险·未点击 | @click=有；disabled=否；title=复制一份，改两个点就是新路线 |
| 🗑 | 危险·未点击 | @click=有；disabled=否；title=删除 |
| 新建模板 | 未分类/导航·未点击 | 未匹配安全词 |
| ✎ | 未分类/导航·未点击 | 未匹配安全词 |

### `/task-runs` — 任务执行

- HTTP 200；加载 3.82s；最终 URL `http://127.0.0.1:5173/task-runs`；按钮/链接 110 个（去重 9）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.83s；请求：['GET /api/v1/alarms?limit=200', 'GET /api/v1/task-runs?limit=50'] |
| 详情 | 正常 | 文本变更6; 网络1; URL不变; toast0; 弹窗1; 弹窗标题「并发审计 计划中  开始 — · 结束 — · 点位 0/3」; 耗时1.76s；文本：['+并发审计', '+计划中']；请求：['GET /api/v1/task-runs/32'] |
| ✕ | 正常 | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 原生对话框1; 耗时1.86s |
| 报告 | 危险·未点击 | @click=有；disabled=否；title=导出这趟巡检的 xlsx 报告 |
| 单点下发 | 危险·未点击 | @click=有；disabled=否；title=— |
| 接着跑 | 危险·未点击 | @click=有；disabled=否；title=从第一个失败的点继续，不重复已完成的点 |
| 从模板生成计划 | 未分类/导航·未点击 | 未匹配安全词 |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 巡航 | 未分类/导航·未点击 | 未匹配安全词 |

### `/points` — 巡检点位

- HTTP 200；加载 3.86s；最终 URL `http://127.0.0.1:5173/points`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.73s；请求：['GET /api/v1/robots/1/nav-points?map_name=map1&path_name=', 'GET /api/v1/alarms?limit=200'] |
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.77s |
| 同步到机器人 | 危险·未点击 | @click=无；disabled=是；title=点位下发要等真机联调 + 现场授权 |
| map1 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 去地图打点 | 未分类/导航·未点击 | 未匹配安全词 |

### `/inspection` — 人工巡检

- HTTP 200；加载 3.57s；最终 URL `http://127.0.0.1:5173/inspection`；按钮/链接 21 个（去重 9）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.72s；请求：['GET /api/v1/inspection/plans', 'GET /api/v1/inspection/tasks'] |
| 详情 | 正常 | 文本变更6; 网络1; URL不变; toast0; 弹窗1; 弹窗标题「泵房日常巡检 · 10-22 早班 待执行  进度 0/2 」; 耗时1.75s；文本：['+泵房日常巡检 · 10-22 早班', '+待执行']；请求：['GET /api/v1/inspection/tasks/2'] |
| 生成任务 | 危险·未点击 | @click=有；disabled=否；title=— |
| 删除 | 危险·未点击 | @click=有；disabled=否；title=— |
| 新建计划 | 未分类/导航·未点击 | 未匹配安全词 |
| 编辑 | 未分类/导航·未点击 | 未匹配安全词 |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 手机打卡 | 未分类/导航·未点击 | 未匹配安全词 |
| 完成 | 未分类/导航·未点击 | 未匹配安全词 |

### `/task-calendar` — 任务日历

- HTTP 200；加载 4.32s；最终 URL `http://127.0.0.1:5173/task-calendar`；按钮/链接 12 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 返回上一页 | 正常 | 文本变更6; 网络5; URL变化; toast0; 弹窗0; 耗时2.63s；文本：['任务日历→人工巡检', '未接入→计划派发 → 扫码打点 → 现场记录 → 缺陷上报；扫码编号对不上会记录在案']；请求：['GET /api/v1/robots/1/status', 'GET /api/v1/alarms?limit=200']；跳转：http://127.0.0.1:5173/inspection |
| 回到驾驶舱 | 未分类/导航·未点击 | 未匹配安全词 |

### `/alarms` — 告警记录

- HTTP 200；加载 5.06s；最终 URL `http://127.0.0.1:5173/alarms`；按钮/链接 85 个（去重 28）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时2.54s；请求：['GET /api/v1/alarms?limit=10&offset=0'] |
| 重置 | **疑似死按钮** | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时1.83s；复核：唯一网络证据为后台轮询，源码 reset() 不重查；请求：['GET /api/v1/alarms?limit=200'] |
| 刷新 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时2.81s；请求：['GET /api/v1/alarms?limit=200'] |
| 工单205 | 正常 | 文本变更6; 网络4; URL变化; toast0; 弹窗0; loading态切换2; 耗时2.17s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=205 |
| ⏹ | 正常 | 文本变更6; 网络0; URL不变; toast0; 弹窗1; 弹窗标题「关闭告警  机器人定位丢失，导航与到点判定不可信  结论 已」; 耗时1.94s；文本：['+关闭告警', '+机器人定位丢失，导航与到点判定不可信'] |
| 工单204 | 正常 | 文本变更6; 网络4; URL变化; toast0; 弹窗0; loading态切换2; 耗时2.75s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=204 |
| 工单203 | 正常 | 文本变更6; 网络4; URL变化; toast0; 弹窗0; loading态切换2; 耗时1.89s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=203 |
| 工单202 | 正常 | 文本变更6; 网络4; URL变化; toast0; 弹窗0; loading态切换1; 耗时2.42s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=202 |
| 工单201 | 正常 | 文本变更6; 网络5; URL变化; toast0; 弹窗0; loading态切换2; 耗时2.13s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=201 |
| 工单200 | 正常 | 文本变更6; 网络4; URL变化; toast0; 弹窗0; loading态切换1; 耗时1.9s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=200 |
| 工单199 | 正常 | 文本变更6; 网络5; URL变化; toast0; 弹窗0; loading态切换2; 耗时2.4s；文本：['告警记录→工单', '告警列表→工单']；请求：['GET /src/pages/WorkOrders.vue', 'GET /src/pages/WorkOrders.vue?index=0&lang.css=&scoped=7c829baa&t；跳转：http://127.0.0.1:5173/work-orders?focus=199 |
| 上一页 | 禁用（未点击） | 按钮 disabled |
| 导出 CSV | 危险·未点击 | @click=有；disabled=否；title=— |
| ✓ | 危险·未点击 | @click=有；disabled=否；title=确认告警 |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| ✎ | 未分类/导航·未点击 | 未匹配安全词 |
| ⏸ | 未分类/导航·未点击 | 未匹配安全词 |
| ⟲ | 未分类/导航·未点击 | 未匹配安全词 |
| → | 未分类/导航·未点击 | 未匹配安全词 |
| 1 | 未分类/导航·未点击 | 未匹配安全词 |
| 2 | 未分类/导航·未点击 | 未匹配安全词 |
| 3 | 未分类/导航·未点击 | 未匹配安全词 |
| … | 其余 4 个未分类项 | 见 JSON |

### `/work-orders` — 工单

- HTTP 200；加载 4.83s；最终 URL `http://127.0.0.1:5173/work-orders`；按钮/链接 154 个（去重 25）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.99s；请求：['GET /api/v1/alarms?limit=200', 'GET /api/v1/work-orders'] |
| 📱 | 危险·未点击 | @click=有；disabled=否；title=复制手机处理链接 |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 告警#261 | 未分类/导航·未点击 | 未匹配安全词 |
| 派给 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| ↑ | 未分类/导航·未点击 | 未匹配安全词 |
| 告警#260 | 未分类/导航·未点击 | 未匹配安全词 |
| 告警#259 | 未分类/导航·未点击 | 未匹配安全词 |
| 告警#258 | 未分类/导航·未点击 | 未匹配安全词 |
| 告警#256 | 未分类/导航·未点击 | 未匹配安全词 |
| … | 其余 15 个未分类项 | 见 JSON |

### `/ai-results` — AI 识别结果

- HTTP 200；加载 6.39s；最终 URL `http://127.0.0.1:5173/ai-results`；按钮/链接 12 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.14s；请求：['GET /api/v1/ai/results', 'GET /api/v1/alarms?limit=200'] |
| 全部算法 ▾ | 未分类/导航·未点击 | 未匹配安全词 |

### `/alarm-rules` — 告警规则

- HTTP 200；加载 6.36s；最终 URL `http://127.0.0.1:5173/alarm-rules`；按钮/链接 12 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新告警状态 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; 耗时1.81s；请求：['GET /api/v1/robots/1/status', 'GET /api/v1/alarms?limit=200'] |
| 去修改阈值 | 未分类/导航·未点击 | 未匹配安全词 |

### `/history` — 历史数据重定向

- HTTP 200；加载 2.95s；最终 URL `http://127.0.0.1:5173/history/tasks`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.29s |
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.3s；请求：['GET /api/v1/robots/1/tasks', 'GET /api/v1/alarms?limit=200'] |
| 导出 CSV | 危险·未点击 | @click=有；disabled=否；title=— |
| 任务记录（2） | 未分类/导航·未点击 | 未匹配安全词 |
| 告警记录（200） | 未分类/导航·未点击 | 未匹配安全词 |

### `/history/tasks` — 历史任务数据

- HTTP 200；加载 2.73s；最终 URL `http://127.0.0.1:5173/history/tasks`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 重置 | **疑似死按钮** | 文本无变化; 网络1; URL不变; toast0; 弹窗0; 耗时2.11s；复核：唯一网络证据为后台轮询，源码 reset() 不重查；请求：['GET /api/v1/alarms?limit=200'] |
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.96s；请求：['GET /api/v1/robots/1/tasks', 'GET /api/v1/alarms?limit=200'] |
| 导出 CSV | 危险·未点击 | @click=有；disabled=否；title=— |
| 任务记录（2） | 未分类/导航·未点击 | 未匹配安全词 |
| 告警记录（200） | 未分类/导航·未点击 | 未匹配安全词 |

### `/history/alarms` — 历史告警数据

- HTTP 200；加载 4.3s；最终 URL `http://127.0.0.1:5173/history/alarms`；按钮/链接 15 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.33s |
| 刷新 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.73s；请求：['GET /api/v1/robots/1/tasks'] |
| 导出 CSV | 危险·未点击 | @click=有；disabled=否；title=— |
| 任务记录（2） | 未分类/导航·未点击 | 未匹配安全词 |
| 告警记录（200） | 未分类/导航·未点击 | 未匹配安全词 |

### `/run-data` — 运行数据

- HTTP 200；加载 3.14s；最终 URL `http://127.0.0.1:5173/run-data`；按钮/链接 12 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.9s；请求：['GET /api/v1/telemetry?hours=24&points=240', 'GET /api/v1/alarms?limit=200'] |
| 近 24 小时 ▾ | 未分类/导航·未点击 | 未匹配安全词 |

### `/reports` — 巡检报表

- HTTP 200；加载 6.14s；最终 URL `http://127.0.0.1:5173/reports`；按钮/链接 14 个（去重 4）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 导出 Excel | 危险·未点击 | @click=无；disabled=否；title=— |
| 打印 / PDF | 未分类/导航·未点击 | 导航链接 |
| 近 7 天 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 统计 | 未分类/导航·未点击 | 未匹配安全词 |

### `/reports/print` — 报表打印页

- HTTP 200；加载 5.44s；最终 URL `http://127.0.0.1:5173/reports/print`；按钮/链接 11 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 关闭 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.86s |
| 打印 / 另存为 PDF | 未分类/导航·未点击 | 未匹配安全词 |

### `/robots` — 机器人台账

- HTTP 200；加载 6.14s；最终 URL `http://127.0.0.1:5173/robots`；按钮/链接 24 个（去重 6）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.2s；请求：['GET /api/v1/devices', 'GET /api/v1/alarms?limit=200'] |
| ⇄ | 危险·未点击 | @click=有；disabled=否；title=测试连接（端口） |
| 🗑 | 危险·未点击 | @click=有；disabled=是；title=删除 |
| 新增设备 | 未分类/导航·未点击 | 未匹配安全词 |
| ◎ | 未分类/导航·未点击 | 未匹配安全词 |
| ✎ | 未分类/导航·未点击 | 未匹配安全词 |

### `/peripherals` — 外设管理

- HTTP 200；加载 5.24s；最终 URL `http://127.0.0.1:5173/peripherals`；按钮/链接 25 个（去重 8）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络5; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.86s；请求：['GET /api/v1/robots/1/status', 'GET /api/v1/alarms?limit=200'] |
| 停用 | 危险·未点击 | @click=有；disabled=否；title=— |
| 删除 | 危险·未点击 | @click=有；disabled=否；title=— |
| JCROB-01（默认场站） ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 规则 | 未分类/导航·未点击 | 未匹配安全词 |
| 云台可见光 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 不关联 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 添加 | 未分类/导航·未点击 | 未匹配安全词 |

### `/cameras` — 摄像头

- HTTP 200；加载 2.75s；最终 URL `http://127.0.0.1:5173/cameras`；按钮/链接 43 个（去重 13）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.84s；请求：['GET /api/v1/videos', 'GET /api/v1/alarms?limit=200'] |
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时2.06s |
| 刷新 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.79s；请求：['GET /api/v1/videos'] |
| 大屏显示 | 正常 | 文本变更1; 网络3; URL不变; toast1; 弹窗0; loading态切换2; 耗时1.84s；toast：已从首页移除；文本：['+已从首页移除']；请求：['PATCH /api/v1/videos/3', 'GET /api/v1/videos'] |
| ⚡ | 危险·未点击 | @click=有；disabled=否；title=一键注册到 go2rtc（实时播放） |
| ⇄ | 危险·未点击 | @click=有；disabled=否；title=测试连通性 |
| ⏸ | 危险·未点击 | @click=有；disabled=否；title=停用 |
| 🗑 | 危险·未点击 | @click=有；disabled=否；title=删除 |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 新增视频源 | 未分类/导航·未点击 | 未匹配安全词 |
| 不上大屏 | 未分类/导航·未点击 | 未匹配安全词 |
| ▶ | 未分类/导航·未点击 | 未匹配安全词 |
| ✎ | 未分类/导航·未点击 | 未匹配安全词 |

### `/env-device` — 环境传感器

- HTTP 200；加载 3.87s；最终 URL `http://127.0.0.1:5173/env-device`；按钮/链接 12 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 禁用（未点击） | 按钮 disabled |
| 新增传感器 | 未分类/导航·未点击 | 未匹配安全词 |

### `/sensor-gateways` — 采集网关

- HTTP 200；加载 4.66s；最终 URL `http://127.0.0.1:5173/sensor-gateways`；按钮/链接 15 个（去重 3）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 测试 | 危险·未点击 | @click=有；disabled=否；title=— |
| 新增网关 | 未分类/导航·未点击 | 未匹配安全词 |
| 🗑 | 未分类/导航·未点击 | 未匹配安全词 |

### `/record/plan` — 录像计划

- HTTP 200；加载 4.21s；最终 URL `http://127.0.0.1:5173/record/plan`；按钮/链接 23 个（去重 4）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 开始录制 | 危险·未点击 | @click=有；disabled=否；title=— |
| 停止 | 危险·未点击 | @click=有；disabled=是；title=— |
| 去回放 | 未分类/导航·未点击 | 未匹配安全词 |
| 新增计划 | 未分类/导航·未点击 | 未匹配安全词 |

### `/record/playback` — 录像回放

- HTTP 200；加载 3.89s；最终 URL `http://127.0.0.1:5173/record/playback`；按钮/链接 18 个（去重 8）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.8s；请求：['GET /api/v1/videos', 'GET /api/v1/recordings'] |
| 重置 | **疑似死按钮** | 文本无变化; 网络0; URL不变; toast0; 弹窗0; 耗时1.81s |
| 清空该相机录像 | 危险·未点击 | @click=有；disabled=是；title=删除这个摄像头的全部录像段 |
| 🗑 | 危险·未点击 | @click=有；disabled=否；title=删除 |
| 全部摄像头 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 去录像计划 | 未分类/导航·未点击 | 导航链接 |
| ▶ | 未分类/导航·未点击 | 未匹配安全词 |
| ⤓ | 未分类/导航·未点击 | 导航链接 |

### `/messages` — 消息中心

- HTTP 200；加载 5.39s；最终 URL `http://127.0.0.1:5173/messages`；按钮/链接 112 个（去重 4）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时2.26s；请求：['GET /api/v1/messages', 'GET /api/v1/robots/1/status'] |
| 查看 | 正常 | 文本变更6; 网络5; URL变化; toast0; 弹窗0; loading态切换1; 耗时1.99s；文本：['+← 返回', '+首页']；请求：['GET /api/v1/robots/1/status', 'GET /api/v1/alarms?limit=200']；跳转：http://127.0.0.1:5173/alarms?status=unacked |
| 全部标为已读 | 危险·未点击 | @click=有；disabled=否；title=— |
| 全部 ▾ | 未分类/导航·未点击 | 未匹配安全词 |

### `/users` — 用户管理

- HTTP 200；加载 4.11s；最终 URL `http://127.0.0.1:5173/users`；按钮/链接 32 个（去重 9）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.78s；请求：['GET /api/v1/users', 'GET /api/v1/alarms?limit=200'] |
| ⚿ | 危险·未点击 | @click=有；disabled=否；title=重置密码 |
| ⏸ | 危险·未点击 | @click=有；disabled=是；title=停用 |
| 🗑 | 危险·未点击 | @click=有；disabled=是；title=删除账号 |
| 新建账号 | 未分类/导航·未点击 | 未匹配安全词 |
| 超级管理员（过渡） ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 只读 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 操作员 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 安全管理员 ▾ | 未分类/导航·未点击 | 未匹配安全词 |

### `/system-status` — 系统状态

- HTTP 200；加载 3.92s；最终 URL `http://127.0.0.1:5173/system-status`；按钮/链接 11 个（去重 1）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本变更2; 网络5; URL不变; toast0; 弹窗0; loading态切换2; 耗时3.29s；文本：['12:29:48 更新→12:29:52 更新', '0 秒→1 秒']；请求：['GET /api/v1/alarms?limit=200', 'GET /api/v1/robots/runtime'] |

### `/settings` — 系统设置

- HTTP 200；加载 2.92s；最终 URL `http://127.0.0.1:5173/settings`；按钮/链接 21 个（去重 4）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 关闭 ▾ | 正常 | 文本变更2; 网络1; URL不变; toast0; 弹窗0; 耗时2.17s；文本：['+开启', '+关闭']；请求：['GET /api/v1/alarms?limit=200'] |
| 保存配置 | 危险·未点击 | @click=有；disabled=是；title=— |
| 撤销 | 未分类/导航·未点击 | 未匹配安全词 |
| 开启 ▾ | 未分类/导航·未点击 | 未匹配安全词 |

### `/notify` — 告警通知

- HTTP 200；加载 6.81s；最终 URL `http://127.0.0.1:5173/notify`；按钮/链接 20 个（去重 6）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 刷新 | 正常 | 文本无变化; 网络4; URL不变; toast0; 弹窗0; 耗时1.79s；请求：['GET /api/v1/notify/channels', 'GET /api/v1/notify/logs?limit=30&only_failed=false'] |
| 测试 | 危险·未点击 | @click=有；disabled=否；title=— |
| ⏸ | 危险·未点击 | @click=有；disabled=否；title=启用/停用 |
| 🗑 | 危险·未点击 | @click=有；disabled=否；title=删除 |
| 新增通道 | 未分类/导航·未点击 | 未匹配安全词 |
| ✎ | 未分类/导航·未点击 | 未匹配安全词 |

### `/oplog` — 系统日志

- HTTP 200；加载 5.68s；最终 URL `http://127.0.0.1:5173/oplog`；按钮/链接 17 个（去重 4）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 查询 | 正常 | 文本无变化; 网络1; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.88s；请求：['GET /api/v1/audit-logs?limit=50&offset=0'] |
| 重置 | 正常 | 文本无变化; 网络2; URL不变; toast0; 弹窗0; loading态切换2; 耗时1.87s；请求：['GET /api/v1/audit-logs?limit=50&offset=0', 'GET /api/v1/alarms?limit=200'] |
| 全部动作 ▾ | 未分类/导航·未点击 | 未匹配安全词 |
| 校验审计链 | 未分类/导航·未点击 | 未匹配安全词 |

### `/keys` — 接口密钥

- HTTP 200；加载 5.86s；最终 URL `http://127.0.0.1:5173/keys`；按钮/链接 14 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 新建密钥 | 未分类/导航·未点击 | 未匹配安全词 |
| 🗑 | 未分类/导航·未点击 | 未匹配安全词 |

### `/device-keys` — 设备接入凭证

- HTTP 200；加载 3.65s；最终 URL `http://127.0.0.1:5173/device-keys`；按钮/链接 10 个（去重 0）

本页无内容区按钮/链接。

### `/m/check` — 移动端任务列表

- HTTP 200；加载 2.97s；最终 URL `http://127.0.0.1:5173/m/check`；按钮/链接 3 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 巡检任务 | 未分类/导航·未点击 | 未匹配安全词 |
| 工单 | 未分类/导航·未点击 | 未匹配安全词 |

### `/m/work-order` — 移动端工单列表

- HTTP 200；加载 4.7s；最终 URL `http://127.0.0.1:5173/m/work-order`；按钮/链接 3 个（去重 2）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 巡检任务 | 未分类/导航·未点击 | 未匹配安全词 |
| 工单 | 未分类/导航·未点击 | 未匹配安全词 |

### `/m/task/2` — 移动端任务详情

- HTTP 200；加载 3.22s；最终 URL `http://127.0.0.1:5173/m/task/2`；按钮/链接 5 个（去重 5）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 扫码 | 未分类/导航·未点击 | 未匹配安全词 |
| 正常 | 未分类/导航·未点击 | 未匹配安全词 |
| 异常 | 未分类/导航·未点击 | 未匹配安全词 |
| 跳过 | 未分类/导航·未点击 | 未匹配安全词 |
| 完成本次巡检（0/2） | 未分类/导航·未点击 | 未匹配安全词 |

### `/m/wo/192` — 移动端工单详情

- HTTP 200；加载 2.82s；最终 URL `http://127.0.0.1:5173/m/wo/192`；按钮/链接 1 个（去重 1）

| 按钮 | 结果 | 证据 |
|---|---|---|
| 核实完成 | 未分类/导航·未点击 | 未匹配安全词 |
