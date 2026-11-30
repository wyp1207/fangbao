# AI 边缘接入 · 过程与实施报告

> 更新时间：2026-11-17
> 范围：绝影 X30 云台（192.168.1.64）+ 室外固定枪机（192.168.1.65）+ 前置（192.168.1.105）+ 防爆机器人（占位）
> 原则：只做验证过的事；每步留证据；不确定的写“未验证”。

---

## 一、结论摘要

| 项 | 状态 |
|---|---|
| 数据模型（ai_result 补列 + 5 张表） | ✅ 迁移 0026/0027，本机通过 |
| ISAPI 抓图 | ✅ .64 可见光/热成像、.65 固定，均 200 |
| 云台预置位联动 | ✅ 接口 + 测试；实机转位待确认 |
| CRIP 适配器 + 轮询 | ✅ 真实 144 条入库，二次 0 新增 |
| 单图分析（A 方案） | ❌ 盒子 HTTP 500，已阻断 |
| Webhook 接收端 | ✅ 本地 216 passed；**部署 8099 进行中** |
| Webhook 网络 | ✅ 盒子 → 192.168.1.248:8099，5ms |
| 告警规则/页面 | ⏳ 未开始（Phase 5） |
| 盒子内存 | ⚠️ 已停 2 个无用容器，释放 158MB；仍无 swap |

---

## 二、过程时间线

### 1. 需求与选型
- 只关注机器人身上相机，办公室相机排除。
- `.170` 有 37 算法（火焰/烟雾/人员/安全），`.169` 只有 12 个（漏油/气体）。
- 决定：`.170` 主力，`.169` 只做漏油（暂不使用）。

### 2. 盒子体检
- `.170`：5.35GB 主机内存、16GB 加速卡、24 核、无 swap；available 1.7–1.9GB。
- `.169`：3.90GB、3GB 加速卡、根分区 100% 满（日志风暴 + 1.8GB 升级包）。
- 结论：zram 不可用（内核未编）；swapfile 可行但 `.169` 根只读受限。
- 已停 `face-library`、`smart-link-solution`，释放约 158MB；8081 全程 200。

### 3. 网络与回调可行性
- 盒子 → `192.168.8.40:8099`：**不通**（无 8.0/24 路由，ICMP/TCP 全超时）。
- 盒子 → `192.168.1.248:8099`：**通，200，5ms**。
- 结论：Webhook 可用，地址用 1.248；轮询保留对账。

### 4. 相机实测
| 相机 | 编码/分辨率 | 抓图 |
|---|---|---|
| `.64` 可见光 101 | H.264 2688×1520 | ISAPI 200，153KB |
| `.64` 热成像 201 | H.264 1280×960 | ISAPI 200，34KB |
| `.65` 固定 101 | H.265 2560×1440 | ISAPI 200，640×360 |
| `.105` 前置 | H.264 640×480 | 仅 RTSP，无 ISAPI |

- `.65` 抓图固定 640×360，改码流不能提高；4MP 证据图需 RTSP 抽帧。
- `.65` 自报 **10M 半双工**，需现场修链路。
- `.64` NTP 客户端固件缺陷（请求 timestamp 全 0），改为平台每 10 分钟 ISAPI 校时。
- `.65` NTP 已生效。

### 5. 数据模型（Phase 1）
- 迁移 `0026_ai_edge`：`ai_result` 补 10 列 + 唯一键 `(source_id, external_event_id)`；新增 `ai_source/ai_stream/ai_preset_rule/ai_review/ai_sample_label`。
- 迁移 `0027`：`ai_result.result_json`。
- 本机 173 → 180 tests；幂等测试通过。
- 历史遗留：本机 `alembic_version` 原本为空，先 stamp 0025 再升级，未改业务表。

### 6. 抓图服务（Phase 2）
- `services/snapshot.py`：`capture_isapi`（stdlib Digest，不引 requests）+ `save_ai_shot`。
- API：`GET /ai/streams`、`POST /ai/snapshots/capture`、`GET /ai/snapshots/{day}/{name}`。
- 种子 4 路：`.64 visible/thermal`、`.105 front`、`.65 fixed`。
- 实测：`.64` 0.27–0.40s；`.65` 0.09s。

### 7. 云台联动（Phase 3）
- `POST /ai/ptz/goto_capture`：转预置位 → dwell → 抓 visible/thermal。
- 预置位限制 1–32；33+ 拒绝。
- 7 条测试；**位置校验（ISAPI status）未实现**，当前固定 dwell。
- 实机转位未执行。

### 8. CRIP 适配器与轮询（Phase 4）
- `adapters/ai/crip.py`：认证、相机、算法、分页日志、图片。
- `services/ai_sync.py`：30s 重叠窗、全分页、幂等、退避、脱敏。
- 真实联调：
  - 第 1 次 poll：144 条，写入 144，1.35s；
  - 第 2 次：4 条，0 新增，4 重复；
  - `ai_result` 148 条（144 + 4 历史）。
- 关键字段：无 snowflake，用日志 `id`；`result` 常空，详情在 `extra`；图片相对路径。
- 图片接口**不强制鉴权**（带不带 Bearer 都 200），需 8081 白名单。

### 9. 单图分析（A 方案，失败）
- `POST /openapi/vam/v1/image/analyze` → **HTTP 500**。
- 盒子 `image/analyze/jobs` 为 0，执行层需要运行态任务；不建任务不可用。
- 代码 `ai_analyze.py` + 10 测试保留，等盒子修复；未产生脏写。

### 10. Webhook 接收端
- `POST /api/v1/ai/callback/{source_key}` + `/ping`。
- token 鉴权、原文落盘、2MB 上限、不写业务。
- 顺带修 uvicorn 访问日志 token 泄漏。
- 本地 216 passed；部署 8099 进行中。

---

## 三、与方案书的对照

方案书：`docs/AI边缘接入-表结构与接口设计.md`（v0.3）、`docs/AI-P0实施计划.md`。

| 方案书 | 实际 | 是否一致 |
|---|---|---|
| `.65` 改 H.264 提高抓图 | 实测主码流已是 H.265 4MP；抓图固定 640，改码流无用 | **偏差，已更正** |
| 平台轮询 5s | 已实现，真实 144 条 | 一致 |
| Webhook 放二期 | 1.248 可达，提前到 P0/P1 | **偏差，合理** |
| 预置位位置校验 | 只做 dwell，未校验 status | **未完成** |
| 单图分析未在方案 | 因视频任务未建，补 A 方案 | **新增，受阻** |
| P1 告警/页面 | 未开始 | 未完成 |

---

## 四、证据清单

| 证据 | 位置 |
|---|---|
| 盒子内存评估 | `192.168.1.169-170-内存只读评估-20261117.md` |
| `.169` 磁盘排查 | `192.168.1.169-根分区只读排查-20261117.md` |
| 云台手册摘要 | `docs/海康双光谱云台-手册摘要.md` |
| RTSP 实测 | `rtsp_probe_report.md` |
| ISAPI 抓图 | `rtsp_frames/ISAPI_PROBE_REPORT.md` |
| NTP | `docs/NTP配置报告-192.168.1.64-65-20261117.md` |
| H.265/停容器 | `192.168.1.170-H265测试与停容器-20261117.md` |
| 外部案例 | `docs/外部案例-借鉴清单.md` |
| 豆包/GLM 评审 | `docs/reviews/AI云台接入-评审-*.md` |
| Phase4 联调 | `docs/reviews/phase4-ai170-live-20261117.md` |
| 单图分析 | `docs/reviews/ai170-single-image-analyze-20261117.md` |
| Webhook 连通性 | `192.168.1.170-Webhook连通性只读测试-20261117.md` |
| 测试 | 216 passed（回调接收端后） |

---

## 五、当前系统状态

| 项 | 状态 |
|---|---|
| 本机 8000 | 运行，新接口已加载 |
| 本机 5173 | 未监听（需恢复） |
| 生产 8099 | ✅ 已部署回调接收端（2026-11-17 17:02） |
| 盒子 8081 | 运行，18 容器（停 2 个） |
| `.65` 链路 | 10M 半双工，待现场修 |
| `.64` 时间 | 平台每 10 分钟校时（待实现定时任务） |

### 生产部署记录（2026-11-17）

- 备份：`/home/ZeroStack/jcrob/_backup_ai_callback_20261117170248/`（含 MANIFEST、sha256、env 600）
- 部署前镜像：`sha256:7c97d49c…`（jc-server:0.2.0）
- 部署后镜像：`sha256:f8df7f3e…`，容器 healthy，restart_count=0
- 构建命令：`docker compose --env-file env -f docker-compose.yml up -d --build jc-server`
- 验证：
  - `/health` 200
  - `/api/v1/ai/callback/ping` 200
  - 带 token POST 200，落盘 2 个 JSON
  - 无 token/错 token 401
  - 访问日志 token 打码，全量日志 0 次泄漏
  - 盒子侧 `192.168.1.248:8099` ping/health 200
- 回滚：恢复备份 3 文件 + 删除 `ai_callback.py` + force-recreate；旧镜像仍在，可秒级回退
- **遗留**：`/app/data/ai_callbacks` 未挂卷，容器重建会丢；需加 `/data/jcrob-platform/ai_callbacks` 挂载

---

## 六、未完成 / 风险

1. Phase 5：告警规则、结果页面、图片展示未做。
2. Webhook 部署后需配 `.170` 任务，才能收到真实 payload。
3. 单图分析被盒子 500 阻断。
4. `.64` 云台位置校验未实现。
5. `ai_stream.rtsp_url` 明文存口令，库/备份需按含密管理。
6. `.170` 图片接口不鉴权，需 8081 白名单。
7. `.65` 链路 10M 半双工。
8. 盒子无 swap，突发 OOM 风险仍在。

---

## 七、回滚

| 变更 | 回滚 |
|---|---|
| 迁移 0026/0027 | `alembic downgrade 0025`（只删新表；列保留） |
| 抓图/PTZ 接口 | revert commit `5de8e02` |
| CRIP/轮询 | revert `b590e5a`、`18583ea` |
| Webhook | revert `f8818bf` + 恢复生产备份 + 重建 |
| 停容器 | `docker start face-library smart-link-solution` |
| 相机 NTP | `rtsp_frames/ntp_backup_*.xml` 回写 |

---

## 八、下一步

1. 部署 Webhook 接收端 → 盒子 `/ping` 200
2. 在 `.170` 任务配置回调地址
3. 抓真实 payload → 按字段映射入库
4. Phase 5：告警规则 + 结果页面
5. `.65` 链路修复 + `.64` 定时校时

---

## 九、收尾状态（2026-11-18）

### 已完成
- 生产 8099：回调接收端 + 入库 + 图片下载 + 告警规则 + `/ai-results` 页面已部署（迁移 0025→0028）
- 真实回调：11-18 15:55 收到 35 条，dog-云台 / 行人闯入 / 0.93 / 图片 320KB
- 告警：P1 critical、P2 warn、60s 去重、多相机独立
- 持久化：`ai_callbacks`、`ai_images` 均已挂卷，重建不丢
- 生产数据：测试数据已清，`ai_result=0`、`alarm_record=283`
- 本机演示：210 条（200 demo + 10 真机），P1 18 / P2 22，DEMO 角标
- 测试：291 passed

### 未完成/风险
- `.65` 链路 10M 半双工（现场修）
- `.64` NTP 固件缺陷，需平台每 10 分钟校时（未实现定时任务）
- 单图分析接口 500（盒子执行层），A 方案暂不可用
- `ai_callbacks`/`ai_images` 无按天清理策略
- 生产 `dog`/`室外` 相机偶发离线
- 生产页面未含 DEMO 角标代码（无 demo 数据，不影响）

### 演示入口
- 本机：`http://127.0.0.1:5173/ai-results`
- 生产：`http://192.168.8.40:8099/ai-results`
