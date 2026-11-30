# .170 单图分析（A 方案）实测与实现 — 20261117

> 范围：本机联调，不部署 8099；只调用 `.170` 计算接口，**未建任务、未改相机/算法/服务配置**。
> 凭据：临时文件注入 `AI170_APP_ID/AI170_APP_SECRET`，不落代码、不落日志、不打印；联调后临时文件已删除。
> 证据：`_ai_analyze_probe_170.json`、`_ai_analyze_probe_170_body.json`、`_ai_analyze_live_170.json`、
> `_ai_analyze_jobs_170.json`（均不含凭据 / token / base64）。

## 1. 实测单图分析（只读计算）

接口：`POST http://192.168.1.170:8081/openapi/vam/v1/image/analyze`
Body：`{"image":"<base64>","algorithm_list":[{"algorithm_id":21},{"algorithm_id":4}],"is_test":false,"timeout":30}`
图片：`data/ai_snapshots/20261117/visible-1794890265-7f571e14.jpg`（153,434 B，JPEG；即 `.64` 抓图）

| 项 | 结果 |
|---|---|
| 认证 `POST /openapi/mc/v1/authenticate` | 200，96 ms，token 138 字符（只在内存） |
| 分析 HTTP | **500** |
| 耗时 | 100 ms（补取原文那次 92 ms） |
| 响应字节 | 55 B，`application/json; charset=utf-8` |
| `code` / `error_msg` | 顶层没有这两个字段（错误体走 `data`） |
| 响应原文 | `{"data":{"errorCode":500,"errorMsg":"服务器错误"}}` |
| `object_list` 长度 | 0（字段不存在） |
| 是否返回 `image_path` | **否** |

调用次数：analyze 共 3 次（1 次实测、1 次补取 500 原文、1 次用平台适配器验证错误映射），无重试循环。

### 1.1 失败原因（与历史证据一致）

- `GET /openapi/vam/v1/image/analyze/jobs`：`total=0`，盒子当前没有任何图片分析任务；
  按协议单图分析要挂在一个**运行态**图片任务下（`task_id`），没有任务就只能拿到 500。
- 2026-11-16 的实测已记录：该盒子图片分析**执行层**异常——建任务/绑算法 200，
  `jobs/run` 恒 500，`allocations` 500，带 `task_id` 的单图分析回 `210050008 Task status is abnormal`
  （`192.168.1.170-平台接入报告.md` 8.2、`192.168.1.170-设备档案.md`）。
- 本次不建任务、不启动任务（改配置且不可逆），所以**真实单图分析跑不通，不是调用参数问题**。

## 2. TDD 实现

| 项 | 内容 |
|---|---|
| 适配器 | `server/app/adapters/ai/crip.py`：`CripClient.analyze_image(image_bytes, algorithm_ids)` |
| 新 service | `server/app/services/ai_analyze.py`：`analyze_snapshot(...)` 写 `ai_result` |
| 新测试 | `server/tests/test_ai_analyze.py`（10 条） |
| 全量 pytest | **205 passed**（原 195 + 新 10） |

### 2.1 RED

先写 `server/tests/test_ai_analyze.py` 并运行，测试在收集阶段即失败：

```
E ImportError: cannot import name 'CripAnalyzeError' from 'app.adapters.ai.crip'
!!! Interrupted: 1 error during collection !!!
```

### 2.2 GREEN 后的行为

`analyze_image`：

- base64 编码图片；`algorithm_list=[{"algorithm_id": id}]`；`is_test=false`；`timeout=30`
- HTTP 读超时 = 30 + 10s 余量（不能比盒子自身超时短）
- 401/403 只续期一次；其余非 2xx 直接抛 `CripHttpError`（message 带盒子 `errorCode/errorMsg`）
- `code!=0` 抛 `CripAnalyzeError`，保留盒子 `error_msg` 原文（如 `429 Algorithm 4 too Many Requests`）
- `code=0` 返回 `{code, error_msg, objects, image_path, raw}`；空 `object_list` 是合法结果

`analyze_snapshot`：

- `algorithm` = 请求顺序里第一个能在盒子字典翻到名字的算法，翻不到退 `image_analyze`
- `boxes_json` = 盒子 `object_list` 原样；`confidence` = 所有框 `score` 最大值（无框 0.0）
- `image_path` = **本地抓图**（盒子返回的结果图路径只写进 `result_json.result_image_path`）
- 盒子回传的结果图 base64 **不落库**（`result_json` 只存 code/error_msg/路径/计数/耗时）
- 失败不写半条记录，异常交给调用方

## 3. 验证

| 项 | 结果 |
|---|---|
| `pytest` 全量 | **205 passed**（19.64 s） |
| 抓图侧证据 | 本机 `ai_result` 已有 `id=3`、`algorithm=snapshot`、`image_path=ai_snapshots/20261117/visible-1794890265-7f571e14.jpg`、`ts=2026-11-17 12:37:45` |
| 真实「抓图→分析→写 ai_result」 | **未落新行**：适配器在分析处抛 `CripHttpError`（HTTP 500 / `500 服务器错误`），总耗时 483 ms；该 `image_path` 的行数 before=1 / after=1，证明失败没有写脏数据 |
| 入库 id / 算法 / 置信度 | **无法给出真实值**（盒子执行层 500）；写入逻辑由单测覆盖（id 自增、算法名、max(score)、本地图路径） |

## 4. 未做与清理

- 未部署 8099；未建/启动/删除 `.170` 任务；未改相机/算法/服务配置；未改 `.169`。
- 未新增 HTTP 路由（本次只交付适配器 + service；页面按钮待盒子能力可用后再接）。
- 临时凭据文件已删除；证据文件不含凭据/token/base64。

## 5. 结论与下一步

平台侧链路（抓图落盘 → 单图分析适配 → 写 `ai_result`）已按 TDD 落地并全绿；
**唯一阻塞在盒子**：图片分析执行层 500，且没有可挂靠的运行态图片任务。

要拿到真实识别结果，任选其一（都需要额外授权，本次未做）：

1. 厂商修复 `.170` 图片分析执行服务（或确认该能力已授权），再用本实现直接跑；
2. 用户明确授权"可建临时图片任务并启动"，用平台脚本建任务 → 挂 21/4 → 启动 → 分析 → 删除任务（可逆但会短时改盒子配置）；
3. 若只需火焰/行人识别，可改走盒子已稳定的**视频流分析**结果轮询（`ai_sync` 已实现），代价是需要一路真实视频流。
