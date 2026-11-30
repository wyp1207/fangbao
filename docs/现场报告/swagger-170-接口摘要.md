# 192.168.1.170:8081 OpenAPI 只读获取与接口摘要

## 0. 获取结果

| 项 | 值 |
|---|---|
| 规范文件 | `D:\Desktop\防爆机器人\swagger-170.json`（581,534 字节，JSON 合法） |
| Swagger 版本 | 2.0 |
| 标题/版本 | CRIP OPENAPI. / v3.8.2 |
| basePath | `/openapi` |
| paths 数量 | **270** |
| operation 数量 | 368 |
| definitions | 593 |
| securityDefinitions | `Bearer`：header `Authorization`，`apiKey` 类型 |

### 获取路径（可复现）

1. 免密登录链接 `http://192.168.1.170:8081/app/main-app/user/login?free=***`
   - 结果：HTTP 200，**无重定向**（最终 URL 与请求 URL 相同），**无 Set-Cookie**，返回 102KB 的 SPA 静态页。
   - 页面内 `window` 无配置，只有 2 个 `<script>`：`/app/main-app/assets/index-1-8f2c03a3-50cd325b.js` 与 `/app/main-app/js/icon-font.js`。
2. 前端 JS 里定位登录方式：`free` 参数 → `GET /pm/secret/associate/user/info`，token **放在 `Authorization: Bearer <free token>` 头**（与平台其它接口一致，`?token=` 只用于微应用 iframe）。
3. `GET /swagger.json`（带 Cookie）→ 403；带 `Authorization: Bearer <free token>` → 仍 403（errorCode 210020027）。
   前端无任何 swagger/api-docs 引用，改用平台微应用同款传参方式：
   `GET /swagger.json?token=<free token>` → **200，581KB JSON**。
4. `/openapi/*` 业务接口用 Web 用户 token 一律 403（该网关只认 app accessToken）；`/openapi/swagger.json`、`/openapi/v3/api-docs` 为 502（该路径无上游），`/v3/api-docs`、`/v2/api-docs`、`/doc.html` 为 404。

> 未做任何写操作：没有创建/修改推送配置、没有建任务、没有启停算法；只做了 GET（含 swagger 自身）。

## 1. 认证

### POST /openapi/mc/v1/authenticate（tag：协议规范）

- 说明：1.1 用 APP ID + 访问秘钥换取 accessToken，**token 有效期 7 天**。
- 请求体 `LoginExpandAppRequest`：`app_id` (string), `app_secret` (string)
- 响应 `LoginExpandAppResponse`：`accessToken` (string)
  - 示例形态：`userToken=...`（base64 串）
- 后续请求头：`Authorization: Bearer <accessToken>`
- 该接口 security 用独立的 `basePath` 定义，不需要先带 token。

### 响应包络（2.3 请求/返回协议）

- 成功：`{"data": ...}`（`SuccessResponse.data`，无类型约束）
- 失败：`{"data": {"errorCode": int, "errorMsg": string}}`
- 实测错误码：`210020027` 身份未认证/过期；`210014008` 接口路由不存在；`210014001` 服务器错误。

## 2. 告警推送 / 回调（tag：结果后处理，前缀 `/openapi/cb/v1`）

| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |
|---|---|---|---|---|
| GET | `/cb/v1/callback/config` | 推送配置列表 | `current`, `page_size`(默认20) | `current/total/page_size` + `data[Callback]` |
| POST | `/cb/v1/callback/config` | 新增推送配置 | body `CreateCallBackRequest` | 新建结果 |
| GET | `/cb/v1/callback/config/{callback_uuid}` | 配置详情 | path uuid | `CallbackDetailResponse`（含 senses） |
| POST | `/cb/v1/callback/config/{callback_uuid}` | 更新配置 | path uuid + body `UpdateCallBackRequest`（body 内还带 `CallbackUuid`） | 更新结果 |
| DELETE | `/cb/v1/callback/config/{callback_uuid}` | 删除配置 | path uuid | — |
| GET | `/cb/v1/callback/config/test_json` | 取模拟测试报文 | `callback_uuid`(必填) | `{test_json: string, version: int}` |
| POST | `/cb/v1/callback/config/test` | 单条模拟推送 | `callback_uuid`, `json_data`(string) | 测试结果 |
| POST | `/cb/v1/callback/config/tests` | 批量模拟推送 | `callback_uuid: [uuid]` | 批量结果 |
| GET | `/cb/v1/callback/config/test_json`... | 见上 | | |
| GET | `/cb/v1/callback/map_job` | 查询任务↔推送绑定 | （规范里误写成 formData `From`） | 绑定列表 |
| POST | `/cb/v1/callback/map_job` | 新增绑定 | `callback_id`, `analysis_job_id`, `job_type`, `interval`, `push_alarm_video_clip` | — |
| PUT | `/cb/v1/callback/map_job` | 修改绑定 | 同上 + `old_callback_id` | — |
| DELETE | `/cb/v1/callback/map_job` | 删除绑定 | `callback_id`, `analysis_job_id`, `job_type` | — |

### Callback / CallbackDetailResponse 字段

- `callback_uuid`：配置 UUID
- `id`：自增 ID
- `name`：推送服务名
- `url`：推送地址（POST 目标）
- `push_type`：**1 = base64 内联，2 = 存储对象（给 URL）**
- `version`：**推送格式版本，示例值 3**
- `oss_id`：对象存储 ID（push_type=2 时用）
- `senses`：场景/输出配置数组
- `jobs[]`（列表接口）：`{job_type: "video"|"image", analysis_job_ids: [uuid]}`
- `test`（列表接口）：0 离线 / 1 在线 / 2 测试中

### senses 结构（`CallBackConfig.senses` → `Sense[]`）

```json
"senses": [
  {
    "value": "video",
    "output":   [ { "value": "user", "list": ["user_id"] } ],
    "extra_fields": [ { "field": "system", "value": "CR" } ],
    "map_fields":  [ { "field": "camera_id", "value": "1",
                       "map_field": "cameraID", "map_value": "20000" } ]
  }
]
```

| 字段 | 类型 | 含义 |
|---|---|---|
| `value` | string | 场景（规范示例 `video`；图片场景对应 `image`，规范未给枚举） |
| `output[]` | `OutputObj{value, list[]}` | 选择要推送的内容块；`value` 为选项名（示例 `user`），`list` 为该块下要输出的字段名（示例 `user_id`） |
| `extra_fields[]` | `Field{field, value}` | 往报文里追加的固定键值（示例 `system` / `CR`） |
| `map_fields[]` | `MapField{field, value, map_field, map_value}` | 字段改名/取值映射：原字段 `field`(原值 `value`) → 新字段 `map_field`(映射值 `map_value`) |

`CreateCallBackRequest` 必填：`name`, `url`, `push_type`, `version`, `senses`；`oss_id` 可选。
`UpdateCallBackRequest` 仅 `version` 必填。

### 版本 3 推送报文（平台 → 第三方）

规范中没有名为 "v3 envelope" 的独立定义；第三方回调接收体就是：

- 视频流场景：`VideoStreamAnalyzeCallbackRequest`（`POST /openapi/video_stream_analyze_simple`，"第三方推送-视频流分析场景回调"）
- 图片场景：`ImageAnalyzeCallbackRequest`（`POST /openapi/image_analyze_simple`）

`VideoStreamAnalyzeCallbackRequest` 顶层字段：

```
snowflake_id       string   数据ID（雪花ID，回调日志里的 data_id）
timestamp          string   报警时间 "2006-01-02 15:04:05"
analysis_job_id    string   分析任务 UUID
camera_id          int64    点位ID
camera_uuid        string
camera_name        string
camera_group       []string
camera_types       []int64  1-实时视频 2-SDK抓图
channel_id         string   国标编码
gps                string   点位经纬度
online_status      int64
stream_url         string   原始流地址
algorithm_id       int64
algorithm_name     string   算法中文名
algorithm_name_en  string   如 CR_PERSON_INVASION
degree             string   报警等级
image_width/height int64
alarm_pic_name     string
alarm_pic_data     string   报警图 base64（push_type=1）
alarm_pic_url      string   报警图 URL（push_type=2）
src_pic_name       string
src_pic_data       string   原图 base64
src_pic_url        string   原图 URL
video_name         string   视频片段名
video_url          string   视频片段 URL
members            []Member 人员信息（人员库场景）
extra              string   扩展信息
result_data        []CallbackResult  报警数据（核心）
```

`CallbackResult`（`result_data[]`）：

```
task_id          int64
algorithm_name / algorithm_en_name / degree
draw_content     []AlgConfig        算法绘制配置
other            string
parameter        {option:{actions:{timestamp:int64}}}
result_data      {task_id, task_result:{class_id, score, extra_data,
                  object_list:[{class_id, score, score_list[], rect:{x,y,width,height}}]}}
```

`ImageAnalyzeCallbackRequest` 与上类似，去掉 camera/stream/video 相关字段（无 `camera_*`、`stream_url`、`video_*`）。

### 推送日志查询

| 方法 | 路径 | 入参 |
|---|---|---|
| POST | `/cb/v1/callback/search` | body：`current`, `page_size`(默认20), `keyword`(任务ID/数据ID), `start_date`, `end_date`, `alert_type`(算法ID) |
| GET | `/cb/v1/callback/export` | query：`export_type`(必填), `keyword`, `alert_type`, `start_date`, `end_date`, `id_list` |
| POST | `/cb/v1/callback/clean` | `start_date`, `end_date` |
| GET/POST | `/cb/v1/callback/clean/settings` | `enable`, `num_quota`（GET 上误挂 body） |

返回 `CallBackLogOldListResponse`：`current/total/page_size` + `data[CallBackLogOldInfo]`：
`id, data_id, push_time, result(0 失败/1 成功/2 重试中), callback_url, task_id, task_type(video|image), analysis_job_id/name/uuid, camera_id/name/url, algorithm_id/name, degree, picture, origin, video, other`。

## 3. 结果 / 记录 / 日志 / 统计（`/openapi/cb/v1`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/cb/v1/log/search` | 告警日志列表 |
| POST | `/cb/v1/log/info` | 告警日志详情（`snowflake_id`） |
| GET | `/cb/v1/log/count` | 日志汇总统计 |
| GET | `/cb/v1/log/export` | 导出（`export_type` 必填，`image=1 只导URL / 2 图片入Excel`） |
| POST | `/cb/v1/log/handle` | 处理状态（销警） |
| POST | `/cb/v1/log/archived` | 归档状态 |
| POST | `/cb/v1/log/remark` | 销警备注 |
| DELETE | `/cb/v1/log`、`/cb/v1/log/by_filter`、`POST /cb/v1/log/delete_batch` | 删除 |
| GET/POST | `/cb/v1/log/clean`, `/cb/v1/log/clean/settings` | 日志清理 |
| GET | `/cb/v1/data_overview/alarm_num` | `today_alarms_num`, `total_alarms_num` |
| GET | `/cb/v1/data_overview/routine` | `archived_alarm`(已处理率), `camera_online`(在线率), `dynamic_algo`(活跃算法率) |
| GET | `/cb/v1/data_overview/alarm_tendency` / `algo_statistics` / `camera_statistics` / `growth_rate` | 趋势/算法/点位/增长率 |
| POST | `/cb/v1/sls/search` | 级联推送告警日志 |
| GET | `/cb/v1/pic_wall` | 告警图片墙 |

`LogRecordSearchRequest` 关键字段：`current`, `page_size`, `start_date`, `end_date`, `keyword`(任务ID/流地址), `alert_type`, `archived`(0/1/2), `degree`, `handle_status`(0/1), `camera_uuid_list[]`, `log_type`, `system_id`, `snowflake_id`。

`LogRecordOld`（列表/详情元素）关键字段：
`id, data_id, task_id, analysis_job_uuid/name, alert_id, alert_type, algorithms[], degree, archived, handle_status, remarks, camera_id/name/group/channel_id/gps, created_at, image_width/height, origin(原图), url(告警图), video(片段), stream_url, whether_alert, associate_* (算法联动), system_id/name`。

## 4. 相机 / 算法 / 任务列表

| 方法 | 路径 | 入参 | 返回 |
|---|---|---|---|
| GET | `/openapi/usm/v1/camera/list` | `current`(1), `page_size`(10), `ids`, `name`, `group_id`, `source_id` | `CameraListResponse{current,page_size,total,data[CameraInfoOld]}`：`camera_id`(uuid), `id`, `name`, `stream_url`, `online_status`(0 离线/1 在线/2 刷新中), `camera_types`(1 实时/2 SDK抓图), `source_id`, `zlm_id`, `gps`, `init_picture`, `width/height`, `exists`, `sdk_info` |
| GET | `/openapi/usm/v1/camera` | `camera_id` | 单个点位 |
| GET | `/openapi/usm/v1/camera/group` | — | 分组树 |
| GET | `/openapi/usm/v1/camera/snap` | `camera_id` | 截图（string） |
| GET | `/openapi/usm/v1/stream/camera_play` | `camera_id` | 代理流地址 |
| GET | `/openapi/am/v1/algorithm/config/list` | `current`*, `page_size`*, `algorithm_id`, `keyword`, `name`, `name_en`, `version`, `select[]` | `AlgorithmConfigListResponse{current,page_size,total,data[AlgorithmConfigInfo]}` |
| GET | `/openapi/am/v1/algorithm/installed/list` | 分页 | 已安装算法 |
| GET | `/openapi/vam/v1/stream/jobs` | 分页 | `ListJobResponse{current,page_size,total,data[Job]}`：`job_id`(uuid), `id`, `name`, `state`, `type`, `callback`(是否已配推送), `turn_camera_quantity`, `turn_interval`, `work_time{weekdays[],periods[]}`, `work_time_type`, `demo_push_enable`, `created_time/updated_time` |
| GET | `/openapi/vam/v1/stream/jobs/{job_id}` | path | 任务详情 |
| GET | `/openapi/vam/v1/image/analyze/jobs` | — | 图片分析任务列表 |
| GET | `/openapi/vam/v1/service/list_executing` | — | 分析服务状态 |

## 5. 未拿到 / 需注意

1. **业务接口未实际调用成功**：`/openapi/*` 需要 `/mc/v1/authenticate` 颁发的 app accessToken；用 Web 免密登录 token 访问一律 403（210020027）。我们没有 APP ID/秘钥，也没有猜。
2. 内部短路径（如 `/cb/v1/...`、`/usm/v1/...`）不是对外路由：`/cb/v1/*` 返回 210014008 路由不存在，`/usm|/am` 直接 500。对外必须走 `/openapi` 前缀。
3. **规范里没有独立的 "v3 报文"s 定义**：`version` 只是 callback 配置字段（示例 3）；实际接收体按 `VideoStreamAnalyzeCallbackRequest` / `ImageAnalyzeCallbackRequest` 理解。
4. **`senses.value` / `output.value` 没有枚举**，只有示例（`video`、`user`）；`senses` 的生成逻辑在未加载的前端微应用里，规范中无更多说明。
5. `GET /cb/v1/callback/map_job` 在规范中带一个 formData `From` 参数、`GET /cb/v1/callback/clean/settings` 误挂了 body —— 属于规范本身的瑕疵。
