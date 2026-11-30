# AI 云台接入 · P0 实施计划（v1）

> 2026-11-17 同步版。范围：X30 云台（1.64）+ 固定枪机（1.65）+ 前置（1.105），防爆机器人占位。
> 原则：先只读验证，再改配置；每步有验收证据；复用现有 `ptz_presets`、`ai-video-box`、录像/告警/工单。

## 一、目标（P0 完成定义）

1. 平台能通过 **ISAPI Digest 抓图**（1.64 可见光/热成像，1.65 固定）
2. 云台按**点位 → 预置位**自动调用，停稳后抓图
3. 抓图落盘，**8099 页面可看、可下载**
4. 盒子结果通过 **5s 轮询**入库（幂等）
5. P1 告警（火焰/烟雾/闯入）**能建单**，P2 告警不建单
6. 全链路有日志、游标、失败可补采

## 二、阶段与顺序

### Phase 0：相机配置（先只读，后改）

| 项 | 内容 | 验收 |
|---|---|---|
| 0.1 | 读 `.65` 编码/时间配置，保存原 XML | 有备份文件（已完成） |
| 0.2 | **不急着改编码**：101 已是 2560×1440 H.265；先测盒子 H.265 解码 | 能解则保持 H.265 |
| 0.3 | 若盒子解不了 H.265 → 改 H.264（只改 2 行），同时确认链路 ≥100M 全双工 | 抓帧成功 |
| 0.4 | 修 `.65` 链路 **10M 半双工**（换线/换口） | 自报 100M/1000M full |
| 0.5 | `.64` / `.65` 配 NTP（`ntp.aliyun.com` 或 `hik-time.ys7.com`） | OSD 与平台时间差 <5s |
| 0.6 | 抓图复测：`.64` 101/201、`.65` 101 | JPEG 200；`.65` 抓图固定 640×360 |
| 0.7 | 4MP 证据图：仅告警时 RTSP 101 抽帧 | 单次 <2s，不常开 |

> 更正：`.65` 的 640×360 是 **ISAPI 抓图尺寸**，不是码流；改码流不会提高抓图分辨率。
> 改编码会短暂断流，选在无人巡检时段；改前导出配置，失败立即回滚。

### Phase 1：数据模型（Alembic）

| 迁移 | 内容 |
|---|---|
| 1.1 | `ai_result` 补列：`external_event_id`、`preset_id`、`stream_type`、`pan/tilt/zoom`、`review_state`、`diagnosis_json`、`evidence_clip` |
| 1.2 | 唯一索引 `(source_id, external_event_id)` |
| 1.3 | 新表 `ai_stream`、`ai_preset_rule` |
| 1.4 | 新表 `ai_review`、`ai_sample_label`（可二期，但先建） |

验收：迁移可升降；现有 `ai_result` 数据不丢。

### Phase 2：抓图服务

```
server/app/services/snapshot.py      # 已存在，扩展 ISAPI Digest
server/app/api/v1/ai_snapshots.py    # 抓图接口
```

接口：

```
POST /api/v1/ai/snapshots/capture
  {robot_id, preset_id?, stream_type: visible|thermal|fixed}
GET  /api/v1/ai/results/{id}/image
```

实现：

- `requests` + `HTTPDigestAuth`，超时 3s，失败重试 1 次
- 存 `/data/jcrob-platform/ai/<yyyy>/<mm>/<dd>/<uuid>.jpg`
- 返回 `{path, width, height, bytes, captured_at}`

验收：`.64` 101/201、`.65` 101 各抓 1 张，页面能打开。

### Phase 3：云台联动

```
任务步骤新增 ptz_goto
  → 调 ptz_presets.goto(preset_id)
  → 轮询 ISAPI status，偏差 ≤2°
  → 热成像稳定 3 帧（ΔT<0.3℃）或 dwell 20s
  → 抓 101 + 201
```

复用 `server/app/services/ptz_presets.py`，不新写 ISAPI 客户端。

验收：任务到点自动转预置位并抓图；失败标 `PTZ_FAILED` 不阻塞后续点。

### Phase 4：盒子适配与轮询

```
server/app/adapters/ai/crip.py
server/app/services/ai_sync.py
```

- 认证 `/openapi/mc/v1/authenticate`
- `POST /cb/v1/log/search`，重叠窗 30s，全分页
- 写 `ai_result`，`external_event_id` 幂等
- 5s 轮询，失败退避
- 内存 >4.0GiB 降频，>4.6GiB 停 P3

验收：本地造 10 条结果，入库 10 条；重复拉取不新增。

### Phase 5：告警与页面

- 规则：P1 火焰/烟雾/闯入，P2 安全帽等，P3 统计
- 抑制：`(camera, type, preset)` 60s
- 页面：
  - AI 结果列表（图、算法、置信度、点位、时间）
  - 告警详情显示抓图
  - 预置位配置页（抓图、ROI、算法）

验收：P1 告警建单；图片可点开；P2 不建单。

## 三、相机配置草案（待执行）

### 1.65 改 H.264 2560×1440

```xml
<StreamingChannel>
  <id>101</id>
  <Video>
    <videoCodecType>H.264</videoCodecType>
    <videoResolutionWidth>2560</videoResolutionWidth>
    <videoResolutionHeight>1440</videoResolutionHeight>
    <videoQualityControl>
      <constantBitRate>4096</constantBitRate>
    </videoQualityControl>
  </Video>
</StreamingChannel>
```

PUT `/ISAPI/Streaming/channels/101`（Digest），改前保存原 XML。

### NTP

优先 `ntp.aliyun.com`（相机能出公网时）；否则平台每 10 分钟 ISAPI 校时。

## 四、验收指标

| 项 | 目标 |
|---|---|
| 抓图成功率 | ≥99%（100 次） |
| 抓图耗时 | 中位 <500ms |
| 点位到抓图 | <25s（含 20s 停留） |
| 轮询入库延迟 | P95 ≤8s |
| 重复率 | 0（唯一键） |
| 内存 | used <4.2GiB，24h 无 OOM |

## 五、不做（P0）

- Webhook（网络不通，二期）
- 复核模型（先留表，不做模型）
- 多机协同
- 视频片段（先抓图，P1 再加）

## 六、风险

| 风险 | 应对 |
|---|---|
| 改 `.65` 编码断流 | 备份、窗口期、失败回滚 |
| 盒子 H.265 解码 | 改 H.264；仍不行用子码流 |
| 云台未到位 | status 校验，超时跳过 |
| 内存不足 | 限并发、降频、停 P3 |
| 相机时间漂移 | NTP/定期校时 |
