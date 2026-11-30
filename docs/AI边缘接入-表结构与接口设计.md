# 边缘 AI 盒子接入：表结构与接口设计（v0.1 设计稿）

> 对象：192.168.1.170 人工智能推理平台 CRIP v3.8.2
> 数据源：`POST /openapi/cb/v1/log/search`（结果查询）、`/cb/v1/log/count`、`/usm/v1/camera/list`、`/am/v1/algorithm/config/list`
> 原则：平台只做“结果消费方”，不拉视频、不做推理；先轮询，后补 Webhook；所有写入幂等、可补采、可对账。

---

## 1. 总体链路

```
┌─────────────────────┐        HTTPS/JSON        ┌──────────────────────┐
│ 边缘盒子 172.16.8.2 │ ◀──── 轮询 5s ────────── │ 平台 FastAPI          │
│ CRIP v3.8.2         │                          │  jc-server           │
│  · 视频任务/算法     │ ──── 结果 JSON ────────▶ │  · ai_sync 服务      │
│  · log/search       │                          │  · 归一化/幂等       │
└─────────────────────┘                          │  · 告警规则/工单     │
                                                 └──────────┬───────────┘
                                                            │
                                          ┌─────────────────┼─────────────────┐
                                          ▼                 ▼                 ▼
                                     ai_result        alarm/work_order    大屏/统计
```

**当前阶段**：平台 → 盒子轮询（盒子在 NAT 后，无法回连平台）。
**二期**：网络打通后启用 `callback`，推送实时、轮询对账。

---

## 2. 表结构

### 2.1 `ai_source` — 盒子注册

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| name | varchar(64) | 显示名，如「170 推理盒」 |
| base_url | varchar(255) | `http://192.168.1.170:8081` |
| vendor | varchar(32) | `crip` |
| auth_type | varchar(16) | `openapi` / `web_token` |
| auth_ref | varchar(64) | **密钥引用名**，真实值在 `deploy/env`，不入库 |
| poll_interval_s | int | 默认 5，允许 2–60 |
| enabled | bool | |
| last_poll_at | datetime | |
| last_error | varchar(255) | 最近一次错误（脱敏） |
| created_at / updated_at | datetime | UTC |

唯一：`name`。

### 2.2 `ai_algorithm` — 算法字典

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| source_id | int FK | |
| external_id | int | 盒子 `algorithm_id`（如 21 火焰） |
| name / name_en | varchar(64) | |
| degree | int | 盒子授权等级 |
| severity | varchar(8) | **平台定级**：P1/P2/P3 |
| enabled | bool | 是否参与告警 |
| config_json | json | ROI/阈值等（只读镜像） |
| updated_at | datetime | |

唯一：`(source_id, external_id)`。

### 2.3 `ai_camera_map` — 相机人工映射

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| source_id | int FK | |
| external_camera_uuid | varchar(64) | 盒子 `camera_id`（32 位 hex） |
| external_camera_name | varchar(64) | |
| video_source_id | int FK nullable | 平台视频源 |
| robot_id | int FK nullable | 归属机器人 |
| point_id | int FK nullable | 巡检点位（可选） |
| mapping_status | varchar(16) | `confirmed` / `pending` / `ignored` |
| confirmed_by | int FK user | |
| confirmed_at | datetime | |

唯一：`(source_id, external_camera_uuid)`。
**未 confirmed 的相机**：结果入库但 `mapping_status=pending`，**不触发告警**。

### 2.4 `ai_job` — 盒子分析任务（只读镜像）

| 字段 | 类型 |
|---|---|
| id / source_id / external_job_id | |
| name / state | |
| camera_count / algorithm_count | int |
| last_seen_at | datetime |

唯一：`(source_id, external_job_id)`。

### 2.5 `ai_result` — 结果（核心表）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | bigint PK | |
| source_id | int FK | |
| external_event_id | varchar(64) | 盒子 `snowflake_id`（**幂等键**） |
| external_log_id | varchar(64) | 盒子 `id` |
| job_external_id | varchar(64) | `analysis_job_uuid` |
| camera_uuid | varchar(64) | |
| camera_name | varchar(64) | |
| algorithm_external_id | int | |
| algorithm_name | varchar(64) | |
| degree | int | |
| severity | varchar(8) | 平台定级快照 |
| confidence | float | 取 `result` 内最高分 |
| image_url | varchar(512) | 盒子原图 URL |
| image_path | varchar(255) | 平台落盘缩略图 |
| image_width / image_height | int | |
| bbox_json | json | 归一化后的框 |
| result_json | json | 盒子原始 `result`，**原样保留** |
| occurred_at | datetime | 盒子 `created_at`，UTC |
| received_at | datetime | 平台入库时间 |
| mapping_status | varchar(16) | 冗余，便于查询 |
| alarm_id | bigint FK nullable | 触发的告警 |
| created_at | datetime | |

索引：

- `UNIQUE (source_id, external_event_id)`
- `INDEX (occurred_at)`
- `INDEX (source_id, camera_uuid, occurred_at)`
- `INDEX (algorithm_external_id, occurred_at)`
- `INDEX (alarm_id)`

**幂等策略**：

1. 优先 `external_event_id`
2. 缺失时用 `sha1(source_id|camera_uuid|algorithm|occurred_at|image_url)`
3. `INSERT ... ON CONFLICT DO NOTHING`（MySQL：`INSERT IGNORE`）

### 2.6 `ai_alarm_rule` — 告警规则

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| source_id | int FK | |
| algorithm_external_id | int | |
| severity | varchar(8) | P1/P2/P3 |
| min_confidence | float | 默认 0.6，火焰/烟雾可 0.5 |
| sustain_count | int | 连续 N 条才告警，默认 1；烟雾 2 |
| window_s | int | 去重窗口，默认 300 |
| create_work_order | bool | P1 默认 true |
| notify_channel_ids | json | 通知渠道 |
| enabled | bool | |

唯一：`(source_id, algorithm_external_id)`。

### 2.7 `ai_sync_cursor` — 增量游标

| 字段 | 类型 |
|---|---|
| source_id | int FK |
| resource | varchar(16)（`log`） |
| cursor_ts | datetime |
| cursor_id | varchar(64) |
| updated_at | datetime |

唯一：`(source_id, resource)`。

### 2.8 `ai_push_config` — 二期 Webhook 配置（预留）

| 字段 | 类型 |
|---|---|
| id / source_id | |
| callback_uuid | varchar(64) |
| url | varchar(255) |
| push_type | int（1 base64 / 2 OSS） |
| version | int（3） |
| senses_json | json |
| enabled / last_push_at / last_error | |

---

## 3. DTO 与字段映射

### 3.1 盒子 `LogRecordOld` → `ai_result`

| 盒子字段 | 平台字段 | 处理 |
|---|---|---|
| `snowflake_id` | `external_event_id` | 必填，幂等 |
| `id` | `external_log_id` | |
| `analysis_job_uuid` / `task_id` | `job_external_id` | 二选一 |
| `camera_id` | `camera_uuid` | 查 `ai_camera_map` |
| `camera_name` | `camera_name` | |
| `algorithms[0].algorithm_id` | `algorithm_external_id` | 多算法时拆多条 |
| `algorithms[0].name` | `algorithm_name` | |
| `degree` | `degree` | |
| `url` / `origin` | `image_url` | 原图 |
| `image_width/height` | 同名字段 | |
| `result` | `result_json` | 原样 |
| `result.object_list[].rect/score` | `bbox_json` / `confidence` | 归一化 |
| `created_at` | `occurred_at` | 统一 UTC |

### 3.2 归一化 bbox

```json
{
  "objects": [
    {"class_id": 1, "score": 0.91, "rect": {"x": 120, "y": 80, "w": 64, "h": 128}}
  ]
}
```

盒子原始 `rect` 用 `x/y/width/height`，统一转成 `w/h`，保留原值到 `result_json`。

---

## 4. 适配器接口（后端）

```python
class AiSourceAdapter(Protocol):
    async def authenticate(self) -> str: ...
    async def list_algorithms(self) -> list[AlgorithmDTO]: ...
    async def list_cameras(self) -> list[CameraDTO]: ...
    async def list_jobs(self) -> list[JobDTO]: ...
    async def search_logs(
        self, *, start: datetime, end: datetime,
        page: int = 1, page_size: int = 100,
        camera_uuids: list[str] | None = None,
        degree: int | None = None,
        log_type: str = "video",
    ) -> LogPageDTO: ...
    async def get_log(self, snowflake_id: str) -> LogDetailDTO: ...
    async def count(self, *, start: datetime, end: datetime) -> dict: ...
    async def health(self) -> HealthDTO: ...
```

实现要点：

- `authenticate` 每次启动换 token，401 自动续期一次
- 响应 `Content-Type: text/plain`，强制 JSON 解析，UTF-8 失败回退 GBK
- `search_logs` 是 **POST + JSON body**，不是 GET query
- 分页字段 `{data, current, page_size, total}`

### 4.1 同步服务

```python
class AiSyncService:
    async def poll_once(self, source_id: int) -> PollResult: ...
    async def backfill(self, source_id: int, start: datetime, end: datetime) -> int: ...
    async def reconcile(self, source_id: int, day: date) -> dict: ...
```

`poll_once` 事务边界：

1. 读游标
2. `search_logs(start=cursor_ts - 5s, end=now)`
3. 逐条 `normalize` → `upsert ai_result`
4. 已映射 + 规则命中 → 告警/工单
5. **更新游标与插入在同一事务**；失败回滚，下次重拉
6. 记录 `last_poll_at` / `last_error`

退避：连续失败 3 次 → 间隔 ×2，上限 60s；成功恢复 5s。

### 4.2 图片落盘

- 只下载**触发告警**的图，存 `/data/jcrob-platform/ai/<yyyy>/<mm>/<dd>/<hash>.jpg`
- 单张上限 2MB，超时 5s；失败不影响结果入库，`image_path=NULL`
- 保留 30 天，清理任务每日执行

---

## 5. 平台 API（对外）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/ai/sources` | 盒子列表/状态 |
| POST/PATCH | `/api/v1/ai/sources` | 新增/修改（admin） |
| GET | `/api/v1/ai/algorithms` | 算法字典 + 平台定级 |
| PATCH | `/api/v1/ai/algorithms/{id}` | 改级别/阈值（admin） |
| GET/POST | `/api/v1/ai/camera-map` | 映射列表/保存（人工确认） |
| GET | `/api/v1/ai/results` | 结果分页（时间/相机/算法/级别） |
| GET | `/api/v1/ai/results/{id}` | 详情 |
| GET | `/api/v1/ai/stats` | 按算法/相机/时段统计 |
| POST | `/api/v1/ai/sync/run` | 手动触发一次（admin） |
| GET | `/api/v1/ai/sync/status` | 游标、延迟、失败数 |
| POST | `/api/v1/ai/backfill` | 补采（admin，带时间范围） |
| POST | `/api/v1/ai/callback/{source_key}` | 二期 Webhook 入口（预留） |

---

## 6. 告警分级（待确认）

| 级别 | 算法 |
|---|---|
| **P1 严重** | 火焰 21、烟雾 20、可燃气体（若装）、人员闯入 4 |
| **P2 重要** | 安全帽 28/194、工作服 33、反光衣 34、吸烟 9、离岗 29、睡岗 35、摔倒 17、打架 129、翻越 86、消防通道 66、气瓶 98 |
| **P3 统计** | 人员计数 30、车辆 31/42/47/61、物品遗失 165、玩手机 87、打电话 120、徘徊 27 |

规则：P1 立即告警 + 建单；P2 告警不建单；P3 只统计。

---

## 7. 迁移与回滚

- 一次 Alembic 迁移新增 8 张表，均为**新增**，不改现有表
- 回滚：`alembic downgrade -1` 删除新表，不影响业务表
- 数据回填：首次接入按 24h 补采，之后增量

---

## 8. 未决

1. **相机映射**：10 台盒子相机 ↔ 平台视频源，需要人工确认
2. **告警分级**：上表待拍板
3. **轮询间隔**：5s 默认，是否按相机数量自适应
4. **Webhook**：网络打通后再做，表已预留

---

# v0.2 增补：机器人相机、预置位与云台联动

> 2026-11-17 增补。范围收窄为**只做机器人身上三路视角**；办公室摄像头标记 `ignored`，不建任务。
> 实测依据：`rtsp_probe_report.md`、`docs/海康双光谱云台-手册摘要.md`。

## 9. `ai_stream` — 机器人视频流

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| robot_id | int FK | X30 / 防爆机器人 |
| stream_type | varchar(16) | `visible` / `thermal` / `front` |
| role | varchar(8) | `main` / `sub` |
| rtsp_url | varchar(512) | 加密存储或引用 env |
| channel | varchar(8) | `101` / `102` / `201` / `202` |
| resolution | varchar(16) | 如 `2688x1520` |
| fps | int | |
| codec | varchar(16) | `h264` |
| status | varchar(16) | `active` / `placeholder` / `disabled` |
| note | varchar(128) | 如“前置未开认证” |

唯一：`(robot_id, stream_type, role)`。

### 9.1 实测流表（X30）

| stream_type | role | 地址 | 分辨率 | 码率 | 用途 |
|---|---|---|---|---|---|
| visible | main | `Channels/101` | 2688×1520 | 1.84M | 抓图/取证 |
| visible | sub | `Channels/102` | 704×576 | 245k | **算法** |
| thermal | main | `Channels/201` | 1280×960 | 2.01M | 测温/抓图 |
| thermal | sub | `Channels/202` | 384×288 | 417k | 快速筛查 |
| front | main | `192.168.1.105:8554/test` | 640×480 | 850k | 前方人员/障碍 |

> 旧地址 `/h264/ch1/main/av_stream` 与 `101` 等价，保留兼容。
> 前置 `8554` **不校验凭据**，必须网络隔离，不能当作“密码正确”。

## 10. `ai_preset_rule` — 预置位 ↔ 算法

| 字段 | 类型 | 说明 |
|---|---|---|
| id | int PK | |
| stream_id | int FK | 云台可见光/热成像 |
| preset_id | int | **1–32**（33+ 为相机特殊位，禁用） |
| preset_name | varchar(32) | 如「泵房」 |
| pan / tilt / zoom | float | 标定时从 ISAPI status 读取 |
| tolerance_deg | float | 到位容差，默认 2.0 |
| dwell_s | int | 停留；默认 20，演示可 10 |
| roi_json | json | 该预置位的 ROI（多边形/矩形） |
| algorithm_ids | json | 该位启用的算法 |
| enabled | bool | |

唯一：`(stream_id, preset_id)`。

## 11. 任务动作 `ptz_goto`

任务模板的点位步骤新增动作：

```json
{
  "type": "ptz_goto",
  "preset_id": 1,
  "dwell_s": 20,
  "require_stable": true,
  "then": ["snapshot_main", "ai_analyze"]
}
```

执行顺序：

```
到达点位（平台判定） → ptz_goto(preset) → 等 status 到位
→ 等热成像稳定（或 dwell 到） → 抓主码流一帧 → 送 AI → 记录 preset_id
```

## 12. 到位与稳定判定（不固定死等 20s）

固定 20s 是手册对“多点测温精度”的建议，不是所有场景都必须。

采用**双条件**：

1. **到位**：ISAPI `status` 读 pan/tilt/zoom，与标定值偏差 ≤ `tolerance_deg`；超时 10s 判失败
2. **稳定**：热成像连续 3 次读数变化 < 0.3℃，或达到 `dwell_s`

```
dwell_s 默认 20（正式）
演示可设 10
最短 8s，最长 20s；稳定即提前结束
```

这样演示 10s 可用，正式仍保精度。

## 13. 云台状态反馈（不自己造协议）

| 方式 | 用途 | 说明 |
|---|---|---|
| ISAPI `GET /ISAPI/PTZCtrl/channels/1/status` | 读 pan/tilt/zoom | 通用、成熟 |
| ISAPI `PUT .../presets/{id}/goto` | 调预置位 | 已有 `ptz_presets` 服务可复用 |
| ONVIF `PresetToken` 事件 | 确认当前预置位 | 相机支持 ONVIF 时优先 |
| 平台记录最后命令 | 兜底 | 不依赖相机上报 |

**复用现有代码**：`server/app/services/ptz.py`、`server/app/services/ptz_presets.py`，不新写 ISAPI 客户端。

## 14. 不做的事

- 不用相机自动巡航/守望/防灼伤（会自主转，和算法打架）
- 不在云台运动过程中抽帧做判据
- 不让机器人本体直连相机（平台统一编排，便于审计）
- 不为每台相机写专用协议（统一走 ISAPI/ONVIF）

## 15. 参考与可复用

| 来源 | 用法 |
|---|---|
| [ONVIF PTZ Service Spec](https://www.onvif.org/specs/srv/ptz/ONVIF-PTZ-Service-Spec.pdf) | PresetToken 事件、GetStatus |
| [Frigate](https://docs.frigate.video/integrations/api/events-events-get/) | 事件 + 查询双通道，快照 URL |
| [ZoneMinder API](https://zoneminder.readthedocs.io/en/stable/api.html) | 按时间/相机分页拉事件 |
| 项目 `ai-video-box` skill | 盒子的认证、算法/相机/结果接口，直接用，不重写 |
| 项目 `ptz_presets.py` | 预置位保存/调用/删除 |
| `python-onvif-zeep` / `requests` | ONVIF 与 ISAPI 客户端，不手写 SOAP/XML |

## 16. 演示与正式两套参数

| 参数 | 正式 | 演示 |
|---|---|---|
| 热成像 dwell | 20s | **10s**（稳定即提前结束） |
| 可见光 dwell | 3–5s | 3s |
| 轮询间隔 | 5s | 5s |
| 到位容差 | 2° | 3° |

演示 10s 可接受，前提是“到位 + 稳定”判定通过；不通过就延长到 20s。

---

# v0.3 修订：外部案例 + 豆包/GLM 评审后的重设计

> 2026-11-17。依据：`docs/外部案例-借鉴清单.md`、`docs/reviews/AI云台接入-评审-*.md`。
> 原则：**不护短**；两家共同指出的问题优先改。

## 17. 三个必须先承认的事实

1. **单云台无法同时“巡检”和“持续盯火”**
   云台在 A 点测温时，B 点着火是看不到的。任何“20s 一个点”的方案，火焰延迟都等于巡检周期。
2. **5.3GiB 主机内存 + 无 swap + 37 算法 = 会 OOM**
   两家评审都把它排第一。必须限并发、限分辨率，并监控内存。
3. **现有 `AiResult` 模型与设计稿不一致**
   `server/app/models/ai.py` 没有 `external_event_id/snowflake_id` 列，只有 `(camera_id, algorithm, ts)` 索引。**先补列和唯一约束**，否则幂等不成立。

## 18. 火焰/烟雾：双路径（P0 必须改）

```
路径 A（巡检）：云台按预置位巡检 → 每个点停 20s → 火焰/烟雾检测
                 延迟 = 巡检周期，P95 可能 3–10 分钟

路径 B（初筛）：前置 640×480 常驻 1–3fps → 火焰/烟雾低阈值初筛
                 命中 → 抢占云台 → 转到热成像预置位复核 → 告警
                 延迟目标 P95 ≤60s（不承诺 30s，需实测）
```

- 路径 B 是“抢占式”：初筛命中时，**暂停当前巡检**，云台转去复核
- 前置摄像头 FOV 有限，只覆盖行进前方，不能替代全场
- 若现场要“全场持续盯火”，必须加**固定广角相机**；现有办公室相机不算
- 验收口径写“**从起火到告警 P95 ≤60s**”，不写 30s

## 19. 轮询：重叠窗 + 全分页 + 水位线

```
start = cursor_ts - 30s      # 重叠窗，防边界丢事件
end   = now
page_size = 100
循环取完所有页（current 递增，直到取满 total）
先 GET /cb/v1/log/count 判断有无新增，再决定是否拉明细
写入用 external_event_id 唯一索引；冲突则跳过
时间以 chrony 对齐，偏差 >5s 告警
```

- 游标推进用 `max(occurred_at)` + `external_event_id` 双水位
- 不用“只取第一页”，否则事件多时会漏
- 轮询间隔 5s；盒子内存高时自动降到 10s

## 20. 抓帧：到位 + 稳定，双判定

```
1. ISAPI 调预置位
2. 读 /ISAPI/PTZCtrl/channels/1/status，偏差 ≤2°
3. 热成像连续 3 帧温差 <0.3℃（或 dwell 到 8–20s）
4. 抓图：优先 ISAPI JPEG
   GET /ISAPI/Streaming/channels/101/picture
   GET /ISAPI/Streaming/channels/201/picture
   （手册未文档化，必须先实测；失败回退 RTSP 抽帧）
5. 图片直接 POST /vam/v1/image/analyze（algorithm_list + base64）
   平台不解码、不转码
```

## 21. 算力与并发（硬限制）

| 项 | 限制 |
|---|---|
| 视频流任务 | **≤2 路**（火焰初筛 1 路 + 巡检 1 路） |
| 图片分析并发 | **≤3** |
| 算法集 | 按请求传 `algorithm_list`，不做模型装卸状态机 |
| 分辨率 | 算法用子码流（704×576 / 384×288） |
| 内存告警 | 主机 used >4.0GiB → 告警；>4.6GiB → 停 P3 |
| 连续失败 | 3 次退避，不熔断（换算法集是秒级到十秒级） |

## 22. 告警抑制

- 键：`(camera_uuid, alert_type, preset_id)`
- 窗口：**60s**；窗口内只保留一条，计数累加
- **火焰/烟雾不抑制**，但同点位 60s 内升级而不是重复建单
- P1 建单；P2 只告警；P3 只统计

## 23. 数据模型补充（v0.3）

### 23.1 现有 `ai_result` 必改

| 新增列 | 说明 |
|---|---|
| external_event_id | 盒子 `snowflake_id`，唯一 |
| preset_id | 云台预置位 |
| stream_type | visible/thermal/front |
| pan/tilt/zoom | 抓帧时位置 |
| review_state | pending/confirmed/rejected |
| diagnosis_json | 规则化诊断建议 |
| evidence_clip | 前后 5s 片段路径 |

唯一索引：`UNIQUE(source_id, external_event_id)`。

### 23.2 新增表

| 表 | 作用 |
|---|---|
| `ai_review` | 复核记录：结果、复核人/模型、耗时、结论 |
| `ai_sample_label` | 误报/漏报标注：tp/fp/fn + 原因 |
| `ai_event_stat` | 小时级事件量，用于容量与抑制调参 |

## 24. 告警闭环升级

```
检测 → 复核（P1 全量 / P2 灰区 / P3 不复核）
→ 告警（抑制 + 升级）
→ 诊断建议（规则模板）
→ 处置（工单/通知/现场）
→ 样本标注（tp/fp/fn）
→ 周报（准确率、误报率、MTTA/MTTR）
```

## 25. 安全

- 盒子 8081 仅允许平台出口 IP 访问（白名单）
- 优先 HTTPS；不支持则 HMAC 签名 + 时间戳
- 前置相机 8554 不校验凭据 → 单独 VLAN/ACL
- 盒子凭据只放 `deploy/env`，轮换独立

## 26. 一期验收口径（诚实版）

| 项 | 目标 |
|---|---|
| 火焰/烟雾 | 预置位巡检能检出；前置初筛命中后 ≤60s 告警（P95，实测后定） |
| 安全帽/工装 | 预置位内 ≥90% 召回（需现场标注集验证） |
| 误报率 | 首周人工统计，目标 <20%，不承诺 <5% |
| 轮询延迟 | 事件发生到平台入库 P95 ≤8s |
| 并发 | 2 路视频 + 3 路图片分析稳定 24h |
| 内存 | 主机 used 稳定 <4.2GiB，无 OOM |

> 所有数字标注“待实测”，不用营销口径。


