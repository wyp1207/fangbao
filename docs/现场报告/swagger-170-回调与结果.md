# CRIP v3.8.2 OpenAPI —— 回调 / 推送 / 结果 结构分析（盒子 192.168.1.170）

| 项 | 值 |
|---|---|
| 数据源 | `D:\Download\swagger.txt`（单行 JSON，581534 字节） |
| 规范 | Swagger **2.0**（`swagger: "2.0"`，非 OpenAPI 3） |
| 标题 / 版本 | `CRIP OPENAPI.` / `v3.8.2` |
| host / basePath | `192.168.1.170:8081` / `/openapi` |
| schemes / 数据格式 | `['http']` / consumes=`['application/json']` produces=`['application/json']` |
| 分析方式 | Python `json.load()` 只读解析；**未调用任何盒子接口** |

---

## 0. 结论摘要（先看这里）

1. **`paths` 总数 = 270 条**，展开后共 **368 个操作**（method 级）。全部接口集中在 `/cb`、`/vam`、`/am`、`/usm`、`/um`、`/cpm` 等 21 个前缀下。
2. **回调/结果全部在 `/cb` 前缀下**：`/cb` = **43 条路径 / 61 个操作**，tag 统一是 **`结果后处理`**。这是 CRIP 的“告警推送 + 告警日志 + 数据看板”模块。
3. **推送报文格式版本 = `version: 3`**，`push_type` 只有两种：`1`=图片以 base64 内嵌，`2`=图片存对象存储（OSS，需配 `oss_id`）。
4. **`senses` 里没有 `algorithm_id` / `camera_id` / `area`**。`senses` 是「推送场景 + 字段映射 + 输出裁剪」的变换器，不是点位/算法绑定表。算法与相机的绑定走 **`/cb/v1/callback/map_job`**（把 callback 配置挂到具体分析任务上）；`area`（ROI）在**算法配置**里（`AlgorithmParameter.roi`），不在回调 schema 里。
5. **v3 推送报文没有 `CallbackData` / `CallbackMessage` / `PushData` 这类名字**。等价物是 `VideoStreamAnalyzeCallbackRequest`（视频流场景）和 `ImageAnalyzeCallbackRequest`（图片场景），它们就是 CRIP 推到第三方 URL 的 body。
6. **✅ 存在「查询告警/结果历史」的接口，不需要只靠回调**。核心是 `POST /cb/v1/log/search`（告警日志分页查询）+ `POST /cb/v1/log/info`（详情），另有 `GET /cb/v1/log/count`、`GET /cb/v1/log/export`（Excel 导出）、`POST /cb/v1/callback/search`（推送日志）、`POST /cb/v1/sls/search`（级联推送日志）。**但注意：列表查询是 POST + JSON body，不是 GET query**（下面 §4 有完整对照）。
7. **结果里的 bbox / 置信度不是强类型字段**：`LogRecordOld.result` 和 `CallbackResult.result_data` 在 spec 里都声明成裸 `object`。可复用的强类型只有 `Object{score, rect{x,y,width,height}, classId}` 和 `Member{score,...}`。→ 想拿准确字段只能抓一次真实报文。

---

## 1. paths 统计

### 1.1 总数

| 指标 | 数量 |
|---|---|
| `paths` 键（路径条数） | **270** |
| 操作总数（路径 × method） | **368** |
| `definitions` 数量 | **593** |
| 全局 `responses` 数量 | **268** |
| tag 数量 | **23** |

方法分布：**POST** 143，**GET** 132，**PUT** 48，**DELETE** 43，**PATCH** 2

### 1.2 按 tag 分组（按操作数降序）

| tag | 操作数 | 说明 |
|---|---|---|
| `结果后处理` | 63 | **回调 / 推送 / 告警日志 / 数据看板 —— 本次重点** |
| `用户及权限` | 39 | 用户、角色、用户组 |
| `算法管理` | 32 | 算法包、算法配置 |
| `通用视频输入` | 27 | 视频输入点位 |
| `视频流分析` | 25 | 视频流分析任务 |
| `算法商店` | 23 | 算法商店 |
| `图片分析` | 22 | 图片分析任务 |
| `应用管理` | 21 | 应用 |
| `人员库` | 21 | 人脸库 |
| `铁路工器具识别` | 19 | 行业算法应用 |
| `级联轸星系统` | 15 | 级联平台 |
| `应用商店` | 14 | 应用商店 |
| `算法底库` | 8 | 算法底库 |
| `枪球联动` | 6 | 枪球联动 |
| `App管理-CRIP` | 6 | App 管理 |
| `App应用管理` | 5 | App 应用管理 |
| `免密登录` | 5 | 免密登录 |
| `数据看板` | 4 | 看板 |
| `接口授权` | 4 | 接口授权 |
| `菜单设置` | 3 | 菜单 |
| `协议规范` | 2 | 协议说明 |
| `节点` | 2 | 节点 |
| `分析服务状态` | 2 | 分析服务状态 |

> 注：tag 数之和（368）大于路径数（270），因为部分操作带多个 tag。

### 1.3 按路径首段前缀分组

| 前缀 | 路径数 | 模块推断 |
|---|---|---|
| `/cb` | 43 | **结果后处理：回调配置 / 推送日志 / 告警日志 / 数据概览 / 图片墙 / 视频监控** |
| `/vam` | 39 | 视频（流）分析 Video Analysis Management |
| `/am` | 32 | 算法管理 Algorithm Management |
| `/usm` | 25 | 用户/人员库 User&Staff Management |
| `/um` | 23 | 用户管理 User Management（登录/登出/权限） |
| `/cpm` | 20 | 应用管理 Core Platform/Application Management |
| `/rta` | 13 | 实时分析 Real-Time Analysis |
| `/acm` | 12 | 算法配置 Algorithm Config Management |
| `/fl` | 12 | 人脸库 Face Library |
| `/sls` | 10 | 级联/系统日志 SysLog Service |
| `/mc` | 9 | 认证中心（/mc/v1/authenticate） |
| `/pm` | 8 | 点位管理 Point/Preset Management |
| `/alglink` | 6 | 算法联动 |
| `/coreapp` | 6 | 核心应用 |
| `/ab` | 5 | AB / 应用打包 |
| `/excel` | 2 | Excel 导入导出 |
| `/image_analyze_simple` | 1 | **第三方推送-图片分析场景回调（单接口）** |
| `/list_api` | 1 | 接口清单 |
| `/stream` | 1 | 流 |
| `/this` | 1 | 自身 |
| `/video_stream_analyze_simple` | 1 | **第三方推送-视频流分析场景回调（单接口）** |

---

## 2. 回调 / 推送 / 告警 / 结果 相关接口清单

> 关键词扫描 `callback / cb / push / alarm / event / result / record / log / statistics` 命中 47 条路径。
> 其中 **43 条全部属于 `/cb` 前缀**，另有 2 条 `*_analyze_simple` 推送回调，剩余 4 条为误命中（`/am/v1/algorithm/update/log`、`/cpm/v1/app/update/log`、`/um/v1/user/login`、`/um/v1/user/logout`，与告警无关）。

### 2.1 回调配置类（核心）

**推送配置 `/cb/v1/callback/*`**

| 方法 | 路径 | summary | 参数 (`*`=必填) | 请求体 schema | 响应 schema (200) |
|---|---|---|---|---|---|
| GET | `/cb/v1/callback/config` | 告警推送配置-获取推送配置列表. | page_size(q), current(q) | — | ListCallbackResponse |
| POST | `/cb/v1/callback/config` | 告警推送配置-新增推送配置. | — | CreateCallBackRequest | CreateCallbackResponse |
| GET | `/cb/v1/callback/config/{callback_uuid}` | 告警推送配置-获取推送配置详情. | callback_uuid(p)* | — | CallbackDetailResponse |
| POST | `/cb/v1/callback/config/{callback_uuid}` | 告警推送配置-更新推送配置. | callback_uuid(p)* | UpdateCallBackRequest | UpdateCallbackResponse |
| DELETE | `/cb/v1/callback/config/{callback_uuid}` | 告警推送配置-删除推送配置. | callback_uuid(p)* | — | DeleteCallbackResponse |
| POST | `/cb/v1/callback/config/test` | 告警推送配置-推送模拟测试. | — | TestCallbackRequest | TestCallbackResponse |
| POST | `/cb/v1/callback/config/tests` | 告警推送配置-批量推送模拟测试. | — | TestCallbacksBatchRequest | TestCallbacksBatchResponse |
| GET | `/cb/v1/callback/config/test_json` | 告警推送配置-获取模拟测试json数据. | callback_uuid(q)* | — | GetCallbackTestJsonResponse |
| GET | `/cb/v1/callback/map_job` | 告警推送配置-获取关联任务推送. | ListMapJobsSwaggerRequest(?) | — | ListMapJobsResponse |
| POST | `/cb/v1/callback/map_job` | 告警推送配置-新增关联任务推送. | — | AddMapJobsRequest | AddMapJobsResponse |
| PUT | `/cb/v1/callback/map_job` | 告警推送配置-修改关联任务推送. | — | ModifyMapJobsRequest | ModifyMapJobsResponse |
| DELETE | `/cb/v1/callback/map_job` | 告警推送配置-删除关联任务推送. | — | DeleteMapJobsRequest | DeleteMapJobsResponse |
| GET | `/cb/v1/callback/export` | 告警推送日志-推送日志导出. | keyword(q), alert_type(q), start_date(q), end_date(q), export_type(q)*, id_list(q) | — | array<uint8> (文件流) |
| POST | `/cb/v1/callback/clean` | 告警推送日志-手动清理日志. | — | LogCleanRequest | CallbackLogCleanResponse |
| GET | `/cb/v1/callback/clean/settings` | 告警推送日志-设置自动清理日志配置. | — | CallbackLogCleanSettingSetRequest | CallbackLogCleanSettingSetResponse |
| POST | `/cb/v1/callback/clean/settings` | 告警推送日志-设置自动清理日志配置. | — | CallbackLogCleanSettingSetRequest | CallbackLogCleanSettingSetResponse |

### 2.2 推送日志 / 告警日志（结果查询与治理）

**推送日志与告警日志 `/cb/v1/log/*`、`/cb/v1/callback/search`、`/cb/v1/sls/search`**

| 方法 | 路径 | summary | 参数 (`*`=必填) | 请求体 schema | 响应 schema (200) |
|---|---|---|---|---|---|
| POST | `/cb/v1/callback/search` | 告警推送日志-获取推送日志列表. | — | CallBackLogOldListRequest | CallBackLogOldListResponse |
| POST | `/cb/v1/log/search` | 告警日志-获取告警日志列表. | — | LogRecordSearchRequest | LogRecordSearchResponse |
| POST | `/cb/v1/log/info` | 告警日志-获取告警日志详情. | — | LogRecordInfoRequest | LogRecordInfoResponse |
| GET | `/cb/v1/log/count` | 告警日志-算法日志获取汇总统计. | — | — | LogCountResponse |
| GET | `/cb/v1/log/export` | 告警日志-导出告警日志. | export_type(q)*, start_date(q), end_date(q), id_list(q), image(q), log_type(q) | — | array<uint8> (文件流) |
| POST | `/cb/v1/log/handle` | 告警日志-更新报警归档处理状态. | — | LogHandleRequest | LogHandleResponse |
| POST | `/cb/v1/log/remark` | 告警日志-更新销警备注. | — | LogUpdateRemarksRequest | LogUpdateRemarksResponse |
| POST | `/cb/v1/log/archived` | 告警日志-更新报警归档状态. | — | LogArchivedRequest | LogArchivedResponse |
| POST | `/cb/v1/log/clean` | 告警日志-手动清理日志. | — | LogCleanRequest | LogCleanResponse |
| GET | `/cb/v1/log/clean/settings` | 告警日志-获取自动清理日志配额. | — | — | LogCleanSettingGetResponse |
| POST | `/cb/v1/log/clean/settings` | 告警日志-设置自动清理日志配置. | — | LogCleanSettingSetRequest | LogCleanSettingSetResponse |
| DELETE | `/cb/v1/log` | 告警日志-批量删除算法日志记录. | — | LogDelBatchRequest | LogDelBatchResponse |
| DELETE | `/cb/v1/log/by_filter` | 告警日志-批量删除算法日志记录(根据过滤条件). | — | LogRecordDeleteByFilterRequest | LogRecordDeleteByFilterResponse |
| POST | `/cb/v1/log/delete_batch` | 告警日志-批量删除算法日志记录(通过主键ID). | — | LogRecordDelBatchRequest | LogRecordDelBatchResponse |
| POST | `/cb/v1/sls/search` | 级联告警推送日志-获取级联推送告警日志列表. | — | SLSLogListRequest | SLSLogListResponse |

### 2.3 数据概览 / 统计（statistics）

**数据概览 `/cb/v1/data_overview/*` 与人流/车流统计**

| 方法 | 路径 | summary | 参数 (`*`=必填) | 请求体 schema | 响应 schema (200) |
|---|---|---|---|---|---|
| GET | `/cb/v1/data_overview/alarm_num` | 数据概览-获取告警个数指标. | — | — | DataOverViewAlarmNumResponse |
| GET | `/cb/v1/data_overview/alarm_tendency` | 数据概览-获取报警统计趋势. | — | — | DataOverViewTendencyResponse |
| GET | `/cb/v1/data_overview/algo_statistics` | 数据概览-各算法报警统计. | — | — | DataOverViewAlgoStatisticsResponse |
| GET | `/cb/v1/data_overview/camera_statistics` | 数据概览-各点位报警统计. | — | — | DataOverViewCameraStatisticsResponse |
| GET | `/cb/v1/data_overview/growth_rate` | 数据概览-获取增长率. | — | — | DataOverViewGrowthRateResponse |
| GET | `/cb/v1/data_overview/routine` | 数据概览-获取通用数据统计. | — | — | DataOverViewRoutineResponse |
| GET | `/cb/person_retention/list` | 人流统计-获取人流统计数据. | start_time(q)*, end_time(q)* | — | PersonRetentionStatisticListResp |
| GET | `/cb/car_retention/list` | 车流统计-获取车流统计数据. | start_time(q)*, end_time(q)* | — | CarRetentionStatisticListResp |

### 2.4 告警图片墙 / 视频监控 / 语音（辅助）

**图片墙 / 语音报警 / 视频监控**

| 方法 | 路径 | summary | 参数 (`*`=必填) | 请求体 schema | 响应 schema (200) |
|---|---|---|---|---|---|
| GET | `/cb/v1/pic_wall` | 告警图片墙-获取告警图片墙. | — | — | PicWallViewResponse |
| POST | `/cb/v1/pic_wall` | 告警图片墙-upsert告警图片墙. | — | PicWallUpsertRequest | PicWallUpsertResponse |
| PUT | `/cb/v1/pic_wall` | 告警图片墙-更新告警图片墙. | — | PicWallUpdateRequest | PicWallUpdateResponse |
| GET | `/cb/v1/alert` | 告警语音设置-获取默认的语音报警基础配置. | — | — | AlertGetBaseConfResponse |
| PUT | `/cb/v1/alert` | 告警语音设置-修改默认的语音报警基础配置. | — | AlertUpdateConfRequest | AlertUpdateConfResponse |
| GET | `/cb/v1/video_monitor/view` | 视频监控-获取视图列表. | — | — | VideoMonitorListResponse |
| POST | `/cb/v1/video_monitor/view` | 视频监控-upsert视图. | — | VideoMonitorUpsertRequest | VideoMonitorUpsertResponse |
| PUT | `/cb/v1/video_monitor/view` | 视频监控-更新视图. | — | VideoMonitorUpdateRequest | VideoMonitorViewInfo |
| GET | `/cb/v1/video_monitor/view/current` | 视频监控-获取当前视图. | — | — | VideoMonitorViewInfo |
| GET | `/cb/v1/video_monitor/cell` | 视频监控-获取视图对应宫格列表. | view_id(q)* | — | VideoMonitorCellInfoResponse |
| POST | `/cb/v1/video_monitor/cell` | 视频监控-增加点位到宫格. | — | VideoMonitorCellAddRequest | CellPostResInfo |
| PUT | `/cb/v1/video_monitor/cell` | 视频监控-更新宫格信息. | — | VideoMonitorCellUpdateRequest | CellPostResInfo |
| DELETE | `/cb/v1/video_monitor/cell` | 视频监控-删除宫格信息. | — | VideoMonitorCellDelRequest | VideoMonitorCellDelResponse |
| POST | `/cb/v1/video_monitor/stream` | 视频监控-获取点位对应的直播流及演示流. | — | VideoMonitorStreamRequest | (inline) |

### 2.5 推送接收端（CRIP 作为调用方 → 推到你的 URL）

这两个**不是**你调 CRIP，而是 **CRIP 回调你**时用的报文契约（spec 把它当接口公开，只是为了让第三方按此 body 实现接收端）：

**第三方推送回调（入站契约）**

| 方法 | 路径 | summary | 参数 (`*`=必填) | 请求体 schema | 响应 schema (200) |
|---|---|---|---|---|---|
| POST | `/image_analyze_simple` | 第三方推送-图片分析场景回调. | — | ImageAnalyzeCallbackRequest | (无 schema 定义) |
| POST | `/video_stream_analyze_simple` | 第三方推送-视频流分析场景回调. | — | VideoStreamAnalyzeCallbackRequest | (无 schema 定义) |

---

## 3. definitions 中回调/推送/结果相关结构（逐字段）

### 3.0 命名总览

含 `Callback`/`CallBack` 的 definition 共 **28** 个：

```
AlarmCallback                        CallbackMapJob
CallBackConfig                       CallbackResult
CallBackLogOldInfo                   CallbackTemplateResponse
CallBackLogOldListRequest            CreateCallBackRequest
CallBackLogOldListResponse           CreateCallbackResponse
Callback                             DeleteCallbackResponse
CallbackDetailResponse               GetCallbackTestJsonResponse
CallbackLogCleanResponse             HttpCallbackOption
CallbackLogCleanSettingGetResponse   ImageAnalyzeCallbackRequest
CallbackLogCleanSettingSetRequest    ListCallbackResponse
CallbackLogCleanSettingSetResponse   TestCallbackRequest
                                     TestCallbackResponse
                                     TestCallbacksBatchRequest
                                     TestCallbacksBatchResponse
                                     UpdateCallBackRequest
                                     UpdateCallbackResponse
                                     VideoStreamAnalyzeCallbackRequest
```

含 `Sense` 的：`Sense`（唯一一个）。含 `Push` 的：`DemoPush`（演示推流开关，与告警无关）。
含 `Event` 的：**0 个**。→ spec 里没有 event 概念，告警统一叫 **log / alert / alarm**。

---

### 3.1 `Sense` —— `senses` 数组元素（重点）

> **先回答关键疑问**：`senses[]` 的元素里**没有** `algorithm_id`、**没有** `camera_id`、**没有** `area`。
> 它只有 4 个字段：`value`(场景) + `extra_fields`(加固定字段) + `map_fields`(字段改名/改值) + `output`(裁剪输出字段)。

**`Sense`**（`senses: array<Sense>`）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `extra_fields` | array<Field> |  | 扩展字段列表 |
| `map_fields` | array<MapField> |  | 映射字段列表 |
| `output` | array<OutputObj> |  | 输出内容列表 |
| `value` | string |  | 场景；例:video |

**`Field`**（`Sense.extra_fields[]`）—— 给报文追加固定字段

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `field` | string |  | 扩展字段名称；例:system |
| `value` | string |  | 扩展字段对应的值；例:CR |

**`MapField`**（`Sense.map_fields[]`）—— 字段级重命名/重取值

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `field` | string |  | 原字段；例:camera_id |
| `map_field` | string |  | 映射字段；例:cameraID |
| `map_value` | string |  | 对应映射字段的值；例:20000 |
| `value` | string |  | 原字段值；例:1 |

**`OutputObj`**（`Sense.output[]`）—— 只推指定输出项

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `list` | array<string> |  | 推送选项对应的列表；例:['user_id'] |
| `value` | string |  | 推送选项；例:user |

**`senses` 的实际语义（按 example 反推）**：

- `value`：场景枚举，example 是 `"video"`（对应 `task_type` 的 `video`/`image`）。
- `map_fields`：example 明确给出 **`camera_id` → `cameraID`，`value=1`（原值）/`map_value=20000`（映射后的值）**。
  → 这就是「点位 ID 换成本系统的点位 ID」的转换表，**不是**绑定关系。
- `extra_fields`：example `field=system, value=CR` → 报文里多一个 `system: "CR"` 常量字段。
- `output`：example `value=user, list=["user_id"]` → 只推 `user_id` 这一项。

> ⚠️ **推论**：想要「只推某个相机 / 某个算法的告警」，**不是**改 `senses`，而是：
> ① 用 `/cb/v1/callback/map_job` 把该 callback 配置绑到具体分析任务（任务本身已绑定点位+算法）；
> ② 或按 `task_id`/`camera_id` 在接收端自己过滤。

---

### 3.2 回调配置结构

**`CreateCallBackRequest`** —— `POST /cb/v1/callback/config` 请求体

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `name` | string | ✅ | 推送服务名称；例:推送服务1 |
| `oss_id` | integer(int32) |  | 对象存储OSS ID |
| `push_type` | integer(int32) | ✅ | 推送方式：1-表示base64 2-表示存储对象；例:1 |
| `senses` | array<Sense> | ✅ | callback推送 关联场景信息 |
| `url` | string | ✅ | 推送url地址；例:http://192.168.0.114:8080/ |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`UpdateCallBackRequest`** —— `POST /cb/v1/callback/config/{callback_uuid}` 请求体

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `CallbackUuid` | string |  | callback推送配置UUID；例:d4a0c4a5bf9c426ea71167150da3d10c |
| `name` | string |  | 推送服务名称；例:推送服务 |
| `oss_id` | integer(int32) |  | 对象存储OSS ID |
| `push_type` | integer(int32) |  | 推送方式：1-表示base64 2-表示存储对象；例:1 |
| `senses` | array<Sense> |  | callback推送 关联场景信息 |
| `url` | string |  | 推送url地址；例:http://192.168.0.114:8081/ |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`CallBackConfig`** —— 内嵌在 `AlarmCallback.callback_config` 里的精简配置

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `push_type` | integer(int32) | ✅ | 推送方式：1-表示base64 2-表示存储对象；例:1 |
| `senses` | array<Sense> | ✅ | callback推送 |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`Callback`** —— `GET /cb/v1/callback/config` 列表项（含运行态 `test`/`jobs`）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `callback_uuid` | string |  | callback UUID；例:d4a0c4a5bf9c426ea71167150da3d10c |
| `create_at` | string |  | 创建时间 (时间戳格式或者标准时间格式，取决于实际使用)；例:2024-01-01 10:00:00 |
| `id` | integer(int32) |  | callback表自增ID；例:1 |
| `jobs` | array<CallbackMapJob> |  | callback推送 所关联的任务 |
| `name` | string |  | 服务名称；例:推送服务 |
| `oss_id` | integer(int32) |  | 对象存储OSS ID |
| `push_type` | integer(int32) |  | 推送方式：1-表示base64 2-表示存储对象；例:1 |
| `test` | integer(int32) |  | 测试状态：0-离线 1-在线 2-测试中；例:0 |
| `update_at` | string |  | 更新时间 (时间戳格式或者标准时间格式，取决于实际使用)；例:2024-01-01 10:00:00 |
| `url` | string |  | 推送url地址；例:http://192.168.0.114:8080/ |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`CallbackDetailResponse`** —— `GET /cb/v1/callback/config/{uuid}` 详情

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `callback_uuid` | string |  | callback推送配置UUID；例:d4a0c4a5bf9c426ea71167150da3d10c |
| `id` | integer(int32) |  | callback推送配置主键ID；例:1 |
| `name` | string |  | 推送服务名称；例:1 |
| `oss_id` | integer(int32) |  | 对象存储OSS ID |
| `push_type` | integer(int32) |  | 推送方式：1-表示base64 2-表示存储对象；例:1 |
| `senses` | array<Sense> |  | callback推送 关联场景信息 |
| `url` | string |  | 推送url地址；例:http://192.168.0.114:8080/ |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`ListCallbackResponse`** —— 列表响应（分页包裹）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `current` | integer(int32) |  | 当前页码；例:1 |
| `data` | array<Callback> |  | callback推送配置列表 |
| `page_size` | integer(int32) |  | 每页大小；例:20 |
| `total` | integer(int32) |  | 数据总条数；例:10000 |

**`CallbackMapJob`** —— `Callback.jobs[]`，回调配置关联的分析任务

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `analysis_job_ids` | array<string> |  | 关联的分析任务ID列表；例:['be669dd9add94c748ac5913c2c9e5679', '16d8e5fb4d04454cbc2a99dadd9081bf'] |
| `job_type` | string |  | callback表自增ID；例:video |

**`MapJob`** —— `GET /cb/v1/callback/map_job` 列表项（含推送状态）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `address_status` | integer(int32) |  | 推送状态；例:0 |
| `analysis_job_id` | string |  | 分析任务关联ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `callback_id` | string |  | 推送配置UUID；例:ecacbf17b8b3461dbb84c5041f4de8d6 |
| `interval` | integer(int32) |  | 推送配置间隔；例:10 |
| `job_type` | string |  | 分析任务类型；例:video |
| `push_alarm_video_clip` | boolean |  | 是否推送报警录制片段；例:False |
| `recent_status` | integer(int32) |  | 最近推送状态；例:0 |
| `recent_time` | string |  | 最近推送时间；例:2024-01-01 00:00:00 |
| `url` | string |  | 推送URL地址；例:http://192.168.0.1:8081 |

**`AddMapJobsRequest`** —— 新增关联任务推送（POST）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `analysis_job_id` | string | ✅ | 分析任务关联ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `callback_id` | string | ✅ | 推送配置UUID；例:ecacbf17b8b3461dbb84c5041f4de8d6 |
| `interval` | integer(int32) |  | 推送配置间隔；例:10 |
| `job_type` | string | ✅ | 分析任务类型；例:video |
| `push_alarm_video_clip` | boolean |  | 是否推送报警录制片段；例:False |

**`ModifyMapJobsRequest`** —— 修改关联任务推送（PUT）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `analysis_job_id` | string | ✅ | 分析任务关联ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `callback_id` | string | ✅ | 更新后推送配置UUID；例:ecacbf17b8b3461dbb84c5041f4de8d6 |
| `interval` | integer(int32) |  | 推送配置间隔；例:8 |
| `job_type` | string | ✅ | 分析任务类型；例:video |
| `old_callback_id` | string | ✅ | 更新前推送配置UUID；例:ecacbf17b8b3461dbb84c5041f4de8d6 |
| `push_alarm_video_clip` | boolean |  | 是否推送报警录制片段；例:False |

**`DeleteMapJobsRequest`** —— 删除关联任务推送（DELETE，**带 body**）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `analysis_job_id` | string | ✅ | 分析任务关联ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `callback_id` | string | ✅ | 推送配置UUID；例:ecacbf17b8b3461dbb84c5041f4de8d6 |
| `job_type` | string | ✅ | 分析任务类型；例:video |

**`ListMapJobsSwaggerRequest`** —— 查询关联任务推送（query 参数）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `analysis_job_id` | string |  | 分析任务ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `job_type` | string |  | 分析任务类型；例:video |

**`AlarmCallback`** —— 任务级告警推送配置（url 不存在会自动建）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `callback_config` | CallBackConfig |  |  |
| `connect_test_param` | object |  | 连通性测试参数；例:{'extra': '123'} |
| `interval` | integer(int32) | ✅ | 推送配置间隔；例:10 |
| `push_alarm_video_clip` | boolean | ✅ | 是否推送报警录制片段；例:False |
| `url` | string | ✅ | 推送地址 不存在则会自动创建；例:http://192.168.1.100:8080/callback |

**`AlarmRecoding`** —— 报警录像/片段参数

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alarm_recording_before` | integer(int64) | ✅ | 报警录像前n秒；例:5 |
| `alarm_recording_duration` | integer(int64) | ✅ | 报警录像时长；例:10 |
| `alarm_recording_enable` | boolean | ✅ | 报警录像启用；例:False |
| `alarm_recording_interval` | integer(int64) | ✅ | 报警录像间隔；例:15 |

**`HttpCallbackOption`** —— 回调执行统计（成功率、队列、线程）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `cb_failed_nums` | integer(int64) |  | 回调失败个数；例:9 |
| `cb_success_nums` | integer(int64) |  | 回调成功个数；例:343 |
| `cb_thread_num` | integer(int64) |  | 回调线程数；例:1 |
| `cb_url` | string |  | http回调url；例:http://192.168.0.59:22222/api/echoCallback |
| `max_queue_size` | integer(int64) |  | 回调最大队列个数；例:1000 |
| `whether_cb_ok` | boolean |  | 是否回调成功；例:True |

---

### 3.3 测试与模板

**`TestCallbackRequest`** —— `POST /cb/v1/callback/config/test` 请求体

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `callback_uuid` | string | ✅ | callback推送配置UUID；例:d4a0c4a5bf9c426ea71167150da3d10c |
| `json_data` | string | ✅ | 模拟测试推送数据；例:{"user_id": 1} |

**`TestCallbackResponse`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `data` | TestResponse |  |  |

**`TestResponse`**（`TestCallbackResponse.data`）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `code` | integer(int32) |  | 模拟测试响应HTTP Code；例:200 |
| `msg` | string |  | 模拟测试响应返回信息；例:OK |

**`TestCallbacksBatchRequest`** —— 批量模拟测试

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `callback_uuid` | array<string> | ✅ | 待测试的callback推送配置UUID列表；例:['d4a0c4a5bf9c426ea71167150da3d10c', 'ecacbf17b8b3461dbb84c5041f4de8d6'] |

**`GetCallbackTestJsonResponse`** —— 取「模拟测试 json」样例

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `test_json` | string |  | 模拟推送测试Json数据 |
| `version` | integer(int32) | ✅ | 推送格式版本；例:3 |

**`CallbackTemplateResponse`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `templateJson` | string |  | callback推送配置模板；例:{} |

---

### 3.4 version 3 推送报文结构

**spec 里没有 `CallbackData` / `CallbackMessage` / `PushData`。** 等价结构是下面两个：

| spec 名称 | 用途 |
|---|---|
| `VideoStreamAnalyzeCallbackRequest` | 视频流分析场景的推送 body（`POST /video_stream_analyze_simple`） |
| `ImageAnalyzeCallbackRequest` | 图片分析场景的推送 body（`POST /image_analyze_simple`） |

**`VideoStreamAnalyzeCallbackRequest`** —— 视频流场景 v3 推送报文

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alarm_pic_data` | string |  | 报警图片(base64)；例:alarm_pic_data_base64 |
| `alarm_pic_name` | string |  | 报警图片名称；例:alarm_picture.jpg |
| `alarm_pic_url` | string |  | 报警图片链接；例:http://example.com/alarm_picture.jpg |
| `algorithm_id` | integer(int64) |  | 算法ID；例:4 |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `algorithm_name_en` | string |  | 算法英文名称；例:CR_PERSON_INVASION |
| `analysis_job_id` | string |  | 分析任务ID；例:ee6234ca5a7541dba61062d66ad82a8b |
| `camera_group` | array<string> |  | 摄像头分组；例:['group1'] |
| `camera_id` | integer(int64) |  | 摄像头ID；例:10 |
| `camera_name` | string |  | 摄像头名称；例:Camera1 |
| `camera_types` | array<integer(int64)> |  | 设备类型；例:[1] |
| `camera_uuid` | string |  | 摄像头UUID；例:aa6234ca5a7541dba61062d66ad82a8b |
| `channel_id` | string |  | 国标编码；例:34020000001310000001 |
| `degree` | string |  | 算法报警等级；例:3 |
| `extra` | string |  | 扩展信息；例:Extra information here |
| `gps` | string |  | gps(点位)；例:50.85045,4.34878 |
| `image_height` | integer(int64) |  | 图片高度；例:1080 |
| `image_width` | integer(int64) |  | 图片宽度；例:1920 |
| `members` | array<Member> |  | 人员 |
| `online_status` | integer(int64) |  | 连接状态(点位)；例:1 |
| `result_data` | array<CallbackResult> |  | 报警数据 |
| `snowflake_id` | string |  | 数据ID；例:1768287987212271616 |
| `src_pic_data` | string |  | 原始图片(base64)；例:src_pic_data_base64 |
| `src_pic_name` | string |  | 原始图片名称；例:source_picture.jpg |
| `src_pic_url` | string |  | 原始图片链接；例:http://example.com/source_picture.jpg |
| `stream_url` | string |  | 流信息；例:rtsp://192.168.0.1:3554/live/2 |
| `timestamp` | string |  | 报警时间戳；例:2006-01-02 15:04:05 |
| `video_name` | string |  | 视频片段名称；例:Example Video |
| `video_url` | string |  | 视频片段链接；例:http://example.com/video.mp4 |

**`ImageAnalyzeCallbackRequest`** —— 图片场景 v3 推送报文（比上面少 camera/stream/video 字段）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alarm_pic_data` | string |  | 报警图片(base64)；例:alarm_pic_data_base64 |
| `alarm_pic_name` | string |  | 报警图片名称；例:alarm_picture.jpg |
| `alarm_pic_url` | string |  | 报警图片链接；例:http://example.com/alarm_picture.jpg |
| `algorithm_id` | integer(int64) |  | 算法ID；例:4 |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `algorithm_name_en` | string |  | 算法英文名称；例:CR_PERSON_INVASION |
| `analysis_job_id` | string |  | 分析任务ID；例:ee6234ca5a7541dba61062d66ad82a8b |
| `degree` | string |  | 算法报警等级；例:3 |
| `extra` | string |  | 扩展信息；例:Extra information here |
| `image_height` | integer(int64) |  | 图片高度；例:1080 |
| `image_width` | integer(int64) |  | 图片宽度；例:1920 |
| `members` | array<Member> |  | 人员 |
| `result_data` | array<CallbackResult> |  | 报警数据 |
| `snowflake_id` | string |  | 数据ID；例:1768287987212271616 |
| `src_pic_data` | string |  | 原始图片(base64)；例:src_pic_data_base64 |
| `src_pic_name` | string |  | 原始图片名称；例:source_picture.jpg |
| `src_pic_url` | string |  | 原始图片链接；例:http://example.com/source_picture.jpg |
| `timestamp` | string |  | 报警时间戳；例:2006-01-02 15:04:05 |

**`CallbackResult`** —— `result_data[]` 元素（每算法一条）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `algorithm_en_name` | string |  | 算法英文名称；例:CR_PERSON_INVASION |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `degree` | string |  | 算法报警等级；例:3 |
| `draw_content` | array<AlgConfig> |  | 算法配置 |
| `other` | string |  | 报警数据其他信息 |
| `parameter` | object |  | 请求参数配置 |
| `result_data` | object |  | 分析结果数据 |
| `task_id` | integer(int64) |  | 任务id；例:4 |

**`Object`** —— bbox + 置信度的强类型载体（`CallbackResult.result_data` 实际内容按此推测）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `classId` | integer(int32) |  | 对象, 貌似某些算法通过其分类（分割绘制） |
| `rect` | Rect |  |  |
| `score` | number(double) |  | 置信度 |
| `scoreList` | array<number(double)> |  | 置信度多维，常用于人脸 |

**`Rect`**（`Object.rect`）—— **bbox**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `height` | integer(int32) |  |  |
| `width` | integer(int32) |  |  |
| `x` | integer(int32) |  |  |
| `y` | integer(int32) |  |  |

**`Member`** —— 人员（人脸）信息，含对比置信度

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `photo` | string |  | 用户图片；例:http://example.com/user_photo.jpg |
| `role` | string |  | 角色(版本兼容，当前版本无此信息，固定为空字符串） |
| `score` | number(double) |  | 对比置信度；例:0.5 |
| `tag` | string |  | 用户标签；例:stranger |
| `user_id` | string |  | 用户ID；例:MSR_21 |
| `user_name` | string |  | 用户名称；例:John Doe |

**`AlgConfig`** —— `CallbackResult.draw_content[]`，算法绘制/语音配置

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `algorithmId` | integer(int64) |  | 算法ID；例:4 |
| `content` | array<ContentUnit> |  | 自定义绘制 |
| `degree` | integer(int64) |  | 告警等级；例:3 |
| `name` | string |  | 算法名称；例:行人闯入 |
| `nameEn` | string |  | 算法英文名；例:CR_PERSON_INVASION |
| `paint` | array<PaintUnit> |  | 绘制风格参数 |
| `threshold` | array<number(double)> |  | 告警阈值；例:[0.4, 0.4, 1, 0] |
| `version` | string |  | 版本号；例:v10 |
| `voiceUrl` | string |  | 告警语音；例:/am/files?path=algorithm_voice/1712815502.7336586.mp3 |

> ⚠️ **重要限制**：`CallbackResult.result_data` 声明为裸 `object`，`LogRecordOld.result` 同样。
> 也就是说 **bbox / 置信度在报文里的确切 JSON 形状，spec 没有强约束**。
> 唯一强类型线索是 `Object{classId, rect, score, scoreList}` + `Rect{x,y,width,height}`。
> 落地前建议：先 `GET /cb/v1/callback/config/test_json?callback_uuid=…` 取平台自己给的报文样例，或抓一包真实推送。

---

### 3.5 结果 / 事件记录结构（历史查询用）

**`LogRecordOld`** —— 告警日志主表（`/cb/v1/log/search`、`/cb/v1/log/info` 返回）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alert_id` | string |  | 算法id；例:4 |
| `alert_type` | string |  | 告警类型(算法名字)；例:行人闯入 |
| `algorithms` | array<string> |  | 算法名称列表 |
| `analysis_job_id` | integer(int64) |  | 分析任务主键ID |
| `analysis_job_name` | string |  | 分析任务名称 |
| `analysis_job_uuid` | string |  | 分析任务唯一ID |
| `archived` | integer(int64) |  | 报警归档状态: 0-未归档 1-正确报警 2-错误报警；例:0 |
| `associate_id` | string |  | 算法联动-联动算法ID |
| `associate_result` | array<string> |  | 算法联动-联动结果 |
| `associate_type` | string |  | 算法联动-联动类型 |
| `association_scene` | string |  | 算法联动-联动场景 |
| `camera_channel_id` | string |  | 国标编号 |
| `camera_gps` | string |  | 点位GPS |
| `camera_group` | array<string> |  | 点位分组 |
| `camera_id` | integer(uint64) |  | 点位主键ID |
| `camera_name` | string |  | 点位名称 |
| `created_at` | string |  | 创建时间 |
| `data_id` | string |  | 告警日志雪花ID |
| `degree` | integer(int32) |  | 告警等级 |
| `extra` | object |  | 扩展信息-用于处理特定算法 |
| `handle_status` | integer(int32) |  | 报警处理状态: 0-未处理 1-已处理 关联销警备注 |
| `id` | string |  | 告警日志ID |
| `image_height` | integer(int64) |  | 图片高度 |
| `image_width` | integer(int64) |  | 图片宽度 |
| `origin` | string |  | 原始图片存储URL资源路径 |
| `other` | string |  |  |
| `remarks` | string |  | 销警备注 |
| `result` | object |  | 报警返回的结果数据 |
| `stream_url` | string |  | 原始流地址 |
| `system_id` | string |  | 来源系统ID |
| `system_name` | string |  | 来源系统名称 |
| `task_id` | string |  | 分析任务UUID |
| `url` | string |  | 告警图片存储URL资源路径 |
| `video` | string |  | 视频片段存储URL资源路径 |
| `whether_alert` | integer(int32) |  | 是否有报警: 0-无 1-有 |

**`LogRecordSearchRequest`** —— 告警日志查询条件

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alert_type` | string |  | 告警类型 |
| `archived` | integer(int64) |  | 告警归档状态; 0-未归档 1-正确报警 2-错误报警 |
| `camera_uuid_list` | array<string> |  | 点位UUID列表 |
| `current` | integer(int32) |  | 当前页码, 默认1；例:1 |
| `degree` | integer(int32) |  | 报警等级 |
| `end_date` | string |  | 结束时间；例:2025-01-01 00:00:00 |
| `handle_status` | integer(int32) |  | 告警处理状态; 0-未处理; 1-已处理 |
| `keyword` | string |  | 搜索关键字(任务id或者流地址) |
| `log_type` | string |  | 告警日志类型；enum=['video', ' image']；例:video |
| `page_size` | integer(int32) |  | 每页大小, 默认20；例:20 |
| `snowflake_id` | integer(int64) |  | 告警日志唯一ID |
| `start_date` | string |  | 起始时间；例:2024-01-01 00:00:00 |
| `system_id` | string |  | 来源系统ID |

**`LogRecordSearchResponse`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `current` | integer(int32) |  | 当前页码 |
| `data` | array<LogRecordOld> |  |  |
| `page_size` | integer(int32) |  | 每页大小 |
| `total` | integer(uint32) |  | 总数 |

**`LogRecordInfoRequest`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `snowflake_id` | string | ✅ | 日志雪花id；例:"3057380409" |

**`LogRecordInfoResponse`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `data` | LogRecordOld |  |  |

**`CallBackLogOldInfo`** —— 推送日志（`/cb/v1/callback/search` 返回），**每次推送的成败记录**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alert_type` | string |  | 算法名称；例:行人闯入 |
| `algorithm_id` | string |  | 算法ID；例:4 |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `analysis_job_id` | integer(int64) |  | 分析任务主键ID；例:1 |
| `analysis_job_name` | string |  | 分析任务名称；例:算法绘制测试" |
| `analysis_job_uuid` | string |  | 分析任务唯一ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `callback_url` | string |  | callback推送的URL；例:http://192.168.0.114:8080/ |
| `camera_id` | integer(uint64) |  | 点位主键ID；例:8 |
| `camera_name` | string |  | 点位名称；例:行人闯入 |
| `camera_url` | string |  | 点位流地址；例:rtsp://192.168.14.235:554/live/1 |
| `data_id` | string |  | callback唯一ID；例:1780065332000157696 |
| `degree` | integer(int32) |  | 告警等级；例:2 |
| `id` | string |  | 主键ID；例:1616 |
| `origin` | string |  | 告警原图；例:/dw/d1dc4b792222410f811812e3b4784f63/alarm_result/2024-04-16/10_47/video_files/picture/178… |
| `other` | string |  | 扩展字段 |
| `picture` | string |  | 告警图片存储URL资源路径；例:/dw/d1dc4b792222410f811812e3b4784f63/alarm_result/2024-04-16/02_47/video_files/resultPictu… |
| `push_time` | string |  | 推送时间；例:2024-01-01 10:00:00 |
| `result` | integer(int32) |  | 推送结果 0-失败 1-成功 2-重试中；例:0 |
| `task_id` | string |  | 分析任务ID；例:1027f24b07604df3a565491ce7ba9f9c |
| `task_type` | string |  | 关联任务类型: video \| image；enum=['video 视频流分析', 'image 图片分析']；例:image |
| `video` | string |  | 视频片段存储URL资源路径；例:/dw/d1dc4b792222410f811812e3b4784f63/alarm_result/2024-04-16/10/video_files/video/341890c2… |

**`CallBackLogOldListRequest`** —— 推送日志查询条件

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alert_type` | string |  | 算法ID；例:4 |
| `current` | integer(int32) | ✅ | 当前页码, 默认1；例:1 |
| `end_date` | string |  | 截止时间；例:2025-01-01 10:00:00 |
| `keyword` | string |  | 搜索关键字; 支持任务ID和数据ID |
| `page_size` | integer(int32) | ✅ | 每页大小, 默认20；例:20 |
| `start_date` | string |  | 起始时间；例:2024-01-01 10:00:00 |

**`CallBackLogOldListResponse`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `current` | integer(int32) |  | 当前页码；例:1 |
| `data` | array<CallBackLogOldInfo> |  |  |
| `page_size` | integer(int32) |  | 每页大小；例:20 |
| `total` | integer(uint32) |  | 总条数；例:10000 |

**`SLSLogInfo`** —— 级联（向上级平台）推送日志

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alarm_pic_url` | string |  | 告警图片路径；例:http://example.com/alarm_picture.jpg |
| `algorithm_id` | string |  | 算法ID；例:4 |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `camera_id` | integer(int32) |  | 点位ID；例:1 |
| `camera_name` | string |  | 点位名称；例:东南侧摄像头1 |
| `camera_uuid` | string |  | 点位唯一标识；例:c005bc1c66374f4b9d22ef63883538ef |
| `create_at` | string |  | 创建时间；例:2024-01-01 10:00:00 |
| `id` | string |  | 主键ID；例:1616 |
| `log_record_snowflake_id` | integer(int64) |  | 告警记录雪花ID(唯一ID)；例:1780065332000157700 |
| `push_time` | string |  | 推送时间；例:2024-01-01 10:00:00 |
| `snowflake_id` | integer(int64) |  | 雪花ID(唯一ID)；例:1780065332000157700 |
| `src_pic_url` | string |  | 原始图片路径；例:http://example.com/picture.jpg |
| `status` | integer(int16) |  | 推送状态 0: 推送成功 -1: 推送失败；例:0 |
| `stream_url` | string |  | 流地址 |
| `system_parent_name` | string |  | 级联推送的父级系统名称；例:CRIP3.0系统 |
| `system_parent_vip` | string |  | 级联推送的父级系统 VIP；例:24.1.1.3 |
| `system_pid` | string |  | 级联推送的父级系统ID；例:9156273efdf947c18451467c837b2cdb |
| `update_at` | string |  | 更新时间；例:2024-01-01 10:00:00 |

**`SLSLogListRequest`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `alert_type` | integer(int32) |  | 异常类型(告警算法) |
| `current` | integer(int32) | ✅ | 当前页码, 默认1；例:1 |
| `end_date` | string |  | 截止时间；例:2025-01-01 10:00:00 |
| `keyword` | string |  | 搜索关键字; 支持雪花ID |
| `page_size` | integer(int32) | ✅ | 每页大小, 默认20；例:20 |
| `start_date` | string |  | 起始时间；例:2024-01-01 10:00:00 |
| `status` | integer(int32) |  | 推送状态：0: 推送成功 -1: 推送失败；例:0 |
| `system_pid` | string |  | 上报系统ID(级联推送上级系统ID) |

**`LogCountResponse`** —— 按点位/算法汇总

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `log_count` | array<LogCountCameraStatistics> |  |  |

**`LogCountCameraStatistics`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `algorithm_list` | array<LogCountAlgorithmStatistics> |  | 点位下的算法维度统计 |
| `camera_id` | integer(uint64) |  | 点位主键ID；例:1 |
| `camera_name` | string |  | 点位名称；例:测试点位 |
| `count` | integer(int64) |  | 点位统计总值；例:1000 |

**`LogCountAlgorithmStatistics`**

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `algorithm_id` | string |  | 算法ID；例:4 |
| `algorithm_name` | string |  | 算法名称；例:行人闯入 |
| `count` | integer(int64) |  | 统计值；例:100 |

**`ResultPath`** —— 分析结果落盘路径（图片 / json / 视频）

| 字段名 | 类型 | 必填 | 含义 / 取值 |
|---|---|---|---|
| `result_alarm_picture` | string |  | 报警图片保存路径；例:/usr/local/corerain/InferenceResult/rtsp:192.168.14.17:9554_task4_signid0_reqid1/ResultAla… |
| `result_json` | string |  | 结果json保存路径；例:/usr/local/corerain/InferenceResult/rtsp:192.168.14.17:9554_task4_signid0_reqid1/ResultJso… |
| `result_src_picture` | string |  | 源图片保存路径；例:/usr/local/corerain/InferenceResult/rtsp:192.168.14.17:9554_task4_signid0_reqid1/ResultSrc… |
| `result_video` | string |  | 结果视频文件保存路径；例:/usr/local/corerain/InferenceResult/rtsp:192.168.14.17:9554_task4_signid0_reqid1/ResultVid… |


**「图片 / 置信度 / bbox / 时间 / 算法 / 相机」六个维度在 spec 中的落点：**

| 维度 | 字段 | 所在结构 | 强度 |
|---|---|---|---|
| 图片 | `url`（告警图）、`origin`（原图）、`video`（片段） | `LogRecordOld` | ✅ 强类型 string(路径) |
| 图片 | `alarm_pic_url` / `alarm_pic_data` / `src_pic_url` / `src_pic_data` | `*AnalyzeCallbackRequest` | ✅ 强类型 |
| 图片 | `picture`、`origin`、`video`、`camera_url` | `CallBackLogOldInfo` | ✅ 强类型 |
| 图片 | `image_width` / `image_height` | `LogRecordOld`、`*AnalyzeCallbackRequest` | ✅ 强类型 int64 |
| 置信度 | `score` | `Object`、`Member` | ✅ 强类型 double |
| 置信度 | `result` / `result_data`（内含 score） | `LogRecordOld`、`CallbackResult` | ⚠️ 裸 `object`，未强类型 |
| bbox | `rect{x,y,width,height}` | `Rect`（`Object.rect`） | ✅ 强类型 int32 |
| bbox | 同上，但藏在 `result_data` 里 | `CallbackResult.result_data` | ⚠️ 裸 `object`，未强类型 |
| 时间 | `created_at` | `LogRecordOld` | ✅ string |
| 时间 | `timestamp` | `*AnalyzeCallbackRequest` | ✅ string |
| 时间 | `push_time` | `CallBackLogOldInfo`、`SLSLogInfo` | ✅ string |
| 算法 | `alert_id`（算法 ID）、`alert_type`（算法名）、`algorithms[]` | `LogRecordOld` | ✅ 强类型 |
| 算法 | `algorithm_id`、`algorithm_name`、`algorithm_name_en`、`degree` | `*AnalyzeCallbackRequest` | ✅ 强类型 |
| 算法 | `algorithm_id`、`algorithm_name`、`alert_type` | `CallBackLogOldInfo`、`SLSLogInfo` | ✅ 强类型 |
| 相机 | `camera_id`(uint64)、`camera_name`、`camera_channel_id`(国标)、`camera_gps`、`camera_group[]` | `LogRecordOld` | ✅ 强类型 |
| 相机 | `camera_id`、`camera_uuid`、`camera_name`、`channel_id`、`gps`、`camera_types[]` | `*AnalyzeCallbackRequest` | ✅ 强类型 |
| 相机 | `camera_id`、`camera_name`、`camera_url`、`camera_uuid` | `CallBackLogOldInfo`、`SLSLogInfo` | ✅ 强类型 |

---

## 4. 是否存在「查询告警/结果历史」的接口？

### 结论：**有。不只靠回调。**

除了 callback 配置类接口，`/cb` 模块完整提供了「告警日志」的查询、详情、统计、导出、处置能力：

| 用途 | 方法 | 路径 | 请求 | 返回 |
|---|---|---|---|---|
| **告警历史分页查询（最核心）** | POST | `/cb/v1/log/search` | `LogRecordSearchRequest` | `LogRecordSearchResponse{data:[LogRecordOld], total, current, page_size}` |
| **单条告警详情** | POST | `/cb/v1/log/info` | `LogRecordInfoRequest{snowflake_id}` | `LogRecordInfoResponse{data:LogRecordOld}` |
| 告警数量统计（按点位/算法） | GET | `/cb/v1/log/count` | 无 | `LogCountResponse{log_count:[LogCountCameraStatistics]}` |
| 告警导出 Excel | GET | `/cb/v1/log/export` | query: export_type*, start_date, end_date, id_list, image, log_type | 二进制文件流 |
| **推送日志查询**（每次回调的成败） | POST | `/cb/v1/callback/search` | `CallBackLogOldListRequest` | `CallBackLogOldListResponse{data:[CallBackLogOldInfo]}` |
| 推送日志导出 | GET | `/cb/v1/callback/export` | query: export_type*, keyword, alert_type, start_date, end_date, id_list | 二进制文件流 |
| **级联推送日志** | POST | `/cb/v1/sls/search` | `SLSLogListRequest` | `SLSLogListResponse` |
| 告警图片墙 | GET | `/cb/v1/pic_wall` | 无 | `PicWallViewResponse` |
| 告警数指标 | GET | `/cb/v1/data_overview/alarm_num` | 无 | `{today_alarms_num, total_alarms_num}` |
| 告警趋势 | GET | `/cb/v1/data_overview/alarm_tendency` | 无 | 按时间/算法趋势 |
| 各算法报警统计 | GET | `/cb/v1/data_overview/algo_statistics` | 无 | 算法维度统计 |
| 各点位报警统计 | GET | `/cb/v1/data_overview/camera_statistics` | 无 | 点位维度统计 |
| 增长率 | GET | `/cb/v1/data_overview/growth_rate` | 无 | 环比/同比 |
| 通用概览（在线率/处理率） | GET | `/cb/v1/data_overview/routine` | 无 | `{archived_alarm, camera_online, dynamic_algo}` |

### 几个必须注意的细节

1. **列表查询用 POST + JSON body，不是 GET query**。`/cb/v1/log/search`、`/cb/v1/log/info`、`/cb/v1/callback/search`、`/cb/v1/sls/search` 全是 POST。
   只有**统计类**（`log/count`、`data_overview/*`）和**导出类**（`log/export`、`callback/export`）是 GET。
2. **`LogRecordOld` 是「结果」的全量载体**：图片 `url`/`origin`/`video`、算法 `alert_id`/`alert_type`/`algorithms[]`、
   相机 `camera_id`/`camera_name`/`camera_gps`/`camera_channel_id`、时间 `created_at`、等级 `degree`、
   处置 `archived`/`handle_status`/`remarks`、尺寸 `image_width`/`image_height`、原始结果 `result`(object)。
3. **`/cb/v1/log/search` 的过滤维度很够用**：`alert_type`、`degree`、`camera_uuid_list[]`、`start_date`/`end_date`、
   `archived`、`handle_status`、`log_type`(video/image)、`keyword`(任务ID或流地址)、`snowflake_id`、分页 `current`/`page_size`。
4. **所以机器人侧有两种拿结果的姿势**：
   - 实时：配 callback（`version:3`），CRIP 主动 POST 到你的 URL。
   - 补采/对账：`POST /cb/v1/log/search` 按时间窗拉历史，**回调丢了也能补**。

---

## 5. 关键 schema 字段表

见 **§3.1 ~ §3.5** 各小节表格（字段名 / 类型 / 必填 / 含义）。此处不再重复。

必填（`required`）汇总：

| schema | required |
|---|---|
| `CreateCallBackRequest` | name, url, push_type, version, senses |
| `UpdateCallBackRequest` | version |
| `CallBackConfig` | push_type, version, senses |
| `Callback` | version |
| `CallbackDetailResponse` | version |
| `AlarmCallback` | url, interval, push_alarm_video_clip |
| `AlarmRecoding` | alarm_recording_enable, alarm_recording_interval, alarm_recording_before, alarm_recording_duration |
| `TestCallbackRequest` | callback_uuid, json_data |
| `TestCallbacksBatchRequest` | callback_uuid |
| `AddMapJobsRequest` | analysis_job_id, callback_id, job_type |
| `ModifyMapJobsRequest` | analysis_job_id, callback_id, old_callback_id, job_type |
| `DeleteMapJobsRequest` | analysis_job_id, callback_id, job_type |
| `LogRecordInfoRequest` | snowflake_id |
| `LogHandleRequest` | snowflake_id_list, handle_status |
| `LogUpdateRemarksRequest` | snowflake_id, remarks |
| `LogArchivedRequest` | snowflake_id_list, archived |
| `CallBackLogOldListRequest` | page_size, current |
| `SLSLogListRequest` | page_size, current |
| `LogCleanRequest` | start_date, end_date |
| `LogCleanSettingSetRequest` | enable, num_quota |

---

## 6. 创建回调配置的最小 body + 测试推送调用方式

### 6.1 创建回调配置（最小可用 body）

`POST /cb/v1/callback/config`，必填 = `name`、`url`、`push_type`、`version`、`senses`：

```json
{
  "name": "防爆机器人接收端",
  "url": "http://192.168.1.50:8080/crip/callback",
  "push_type": 1,
  "version": 3,
  "senses": [
    {
      "value": "video"
    }
  ]
}
```

字段取舍说明：

- `version`：**必须 3**（spec 无 enum，只有 `example: 3`，但全表所有示例都是 3）。
- `push_type`：`1` = 图片以 **base64 内嵌**在报文里（简单，但报文大）；
  `2` = 图片落到 **对象存储**，报文只给 URL（此时**必须同时给 `oss_id`**，否则图取不到）。
- `senses`：最少一个 `{"value": "video"}`。视频流任务用 `video`，图片分析任务用 `image`。
- `oss_id`：仅 `push_type=2` 时需要。

### 6.2 创建之后必须做的事：绑定分析任务

> **只创建 callback 配置不会推任何东西**。必须把配置关联到具体分析任务（`POST /cb/v1/callback/map_job`）。

```json
{
  "callback_id": "<callback_uuid>",
  "analysis_job_id": "<分析任务ID>",
  "job_type": "video",
  "interval": 10,
  "push_alarm_video_clip": false
}
```

`job_type` 取 `video`（视频流分析）或 `image`（图片分析），要与 `analysis_job_id` 的任务类型一致。

### 6.3 测试推送（不改业务数据的联调路径）

推荐顺序（4 步）：

**① 取平台自带的报文样例**（最省事，直接看到 v3 真实结构）

```http
GET /cb/v1/callback/config/test_json?callback_uuid=<uuid>
→ 200 GetCallbackTestJsonResponse { "test_json": "{...}", "version": 3 }
```

**② 单条模拟推送**

```http
POST /cb/v1/callback/config/test
Content-Type: application/json

{
  "callback_uuid": "<uuid>",
  "json_data": "{\"your\": \"payload\"}"
}
→ 200 TestCallbackResponse { "data": { "code": 200, "msg": "OK" } }
```

> `json_data` 是 **string**（不是 object），内容就是上一步 `test_json` 拿到的字符串。
> 返回的 `code/message` 是**你的接收端**回给 CRIP 的 HTTP 状态，用来自检连通性。

**③ 批量模拟推送**（一次测多个配置）

```http
POST /cb/v1/callback/config/tests

{
  "callback_uuid": [
    "<uuid-1>",
    "<uuid-2>"
  ]
}
→ 200 TestCallbacksBatchResponse
```

**④ 验证是否真的推出去了**

```http
POST /cb/v1/callback/search

{
  "current": 1,
  "page_size": 20
}
→ data[].push_time / data[].result  (0-失败 1-成功 2-重试中) / data[].callback_url
```

真实告警落库后再查历史：`POST /cb/v1/log/search`。

---

## 7. 对接时容易踩的坑（从 spec 里读出来的）

1. **更新配置用 POST，不是 PUT**：`POST /cb/v1/callback/config/{callback_uuid}`（PUT 只用于 `map_job`）。
   且 `UpdateCallBackRequest` 里还有一个**首字母大写的 `CallbackUuid`** 字段（与 path 参数重复）。
2. **`DELETE /cb/v1/callback/map_job` 带 JSON body**（非标准用法，很多 HTTP 客户端会丢 body，容易 400）。
3. **`UpdateCallBackRequest` 的 `required` 只有 `version`**，但实际更新时建议 `name/url/push_type/senses` 全量传，
   否则可能被当空值覆盖（spec 未说明是否 patch 语义）。
4. **enum 里有脏值（带前导空格）**，直接照抄会 400：
   - `export_type`：`['batch_selection', ' conditional_filtering']` → 实际传 `conditional_filtering`（无空格）
   - `log_type`：`['video', ' image']` → 实际传 `image`
   - `image`：`['1', ' 2']` → 实际传 `"2"`
5. **`GET /cb/v1/callback/clean/settings` 被 spec 写成了 `body` 参数**（GET 不该有 body），属于 spec 生成缺陷，以实际抓包为准。
   另注意 `POST /cb/v1/callback/clean` 复用的是「告警日志」的 `LogCleanRequest{start_date, end_date}`，
   对推送日志是否同样按日期区间清理，spec 未明确说明，需实测确认。
6. **`CreateCallbackResponse` 是空对象**，创建后**拿不到** `callback_uuid`；
   必须 `GET /cb/v1/callback/config` 列表里按 `name`/`url` 找回来。
7. **两个接口 `operationId` 重复**：`GET` 与 `POST /cb/v1/callback/clean/settings` 都是 `callbackLogCleanSettingGet`，
   代码生成器会报冲突，需手工改名。
8. **响应包裹结构**：`200` 直接是业务 schema；`default`（错误）是 `ErrorResponse{data: object}`，
   也就是说**错误结构也是裸 object**，没有 code/message 强约束。
9. **`LogRecordOld` 同时有 `id` 和 `data_id` 和雪花 ID**：
   - `id` / `data_id` 都描述为「告警日志ID/雪花ID」→ 实测需确认两者是否同值；
   - 查询/详情/处置接口用的是 **`snowflake_id`**（`LogRecordInfoRequest`、`LogHandleRequest`、`LogUpdateRemarksRequest` 都用它）。
10. **`task_id` 与 `analysis_job_uuid` 同义**（`LogRecordOld.task_id` 描述是“分析任务UUID”，示例值与 `analysis_job_uuid` 相同）。

---

## 附：本次解析的完整 `/cb` 路径清单（43 条）

- `/cb/car_retention/conf` — GET/PATCH
- `/cb/car_retention/conf/clean_now` — POST
- `/cb/car_retention/list` — GET
- `/cb/person_retention/conf` — GET/PATCH
- `/cb/person_retention/conf/clean_now` — POST
- `/cb/person_retention/list` — GET
- `/cb/v1/alert` — GET/PUT
- `/cb/v1/alert/recovery` — POST
- `/cb/v1/alert/voice` — POST
- `/cb/v1/callback/clean` — POST
- `/cb/v1/callback/clean/settings` — GET/POST
- `/cb/v1/callback/config` — GET/POST
- `/cb/v1/callback/config/test` — POST
- `/cb/v1/callback/config/test_json` — GET
- `/cb/v1/callback/config/tests` — POST
- `/cb/v1/callback/config/{callback_uuid}` — GET/POST/DELETE
- `/cb/v1/callback/export` — GET
- `/cb/v1/callback/map_job` — GET/POST/PUT/DELETE
- `/cb/v1/callback/search` — POST
- `/cb/v1/data_overview/alarm_num` — GET
- `/cb/v1/data_overview/alarm_tendency` — GET
- `/cb/v1/data_overview/algo_statistics` — GET
- `/cb/v1/data_overview/camera_statistics` — GET
- `/cb/v1/data_overview/growth_rate` — GET
- `/cb/v1/data_overview/routine` — GET
- `/cb/v1/log` — DELETE
- `/cb/v1/log/archived` — POST
- `/cb/v1/log/by_filter` — DELETE
- `/cb/v1/log/clean` — POST
- `/cb/v1/log/clean/settings` — GET/POST
- `/cb/v1/log/count` — GET
- `/cb/v1/log/delete_batch` — POST
- `/cb/v1/log/export` — GET
- `/cb/v1/log/handle` — POST
- `/cb/v1/log/info` — POST
- `/cb/v1/log/remark` — POST
- `/cb/v1/log/search` — POST
- `/cb/v1/pic_wall` — GET/POST/PUT
- `/cb/v1/sls/search` — POST
- `/cb/v1/video_monitor/cell` — GET/POST/PUT/DELETE
- `/cb/v1/video_monitor/stream` — POST
- `/cb/v1/video_monitor/view` — GET/POST/PUT
- `/cb/v1/video_monitor/view/current` — GET

> 生成时间：由 Python 脚本从 `swagger.txt` 直接解析生成；未对任何盒子发起请求。
