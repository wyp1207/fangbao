# 边缘算法盒 192.168.1.169:8081 — API 文档只读侦察报告

时间：2026-11-16 | 方式：仅 GET / 只读 | 未提交任何表单、未调用 /login、未带任何凭据

## 结论（一句话）

**该盒子的 API 文档不是公开的。** 文档页是一个登录后才可进入的 SPA 路由（Vue + micro-zoe），
未登录访问会被重定向到"登录"页；后端 `/openapi/**` 全部由网关统一鉴权，未带 token 一律
`403 {"errorCode":210020027,"errorMsg":"用户身份未认证或者认证信息过期，请确认后重试。"}`
——包括所有常见的 swagger/openapi JSON 地址。

## 1. 实测 URL 与 HTTP 码

### 文档页 / SPA

| GET | HTTP | 说明 |
|---|---|---|
| `http://192.168.1.169:8081/` | 200 | 102172 B `text/html`，SPA 外壳（`/app/main-app/index.html` 同内容） |
| `.../app/main-app/open-center/api-docs/` | 200 | 同上，**102172 B 完全相同的 index.html**（前端 hash 路由，非静态文档） |
| `.../app/main-app/user/login?free=1` | 200 | 同上，仍是 SPA 外壳（`free` 参数由前端处理，服务端无区别） |
| `.../app/main-app/open-center/api-docs/openapi.json` `.swagger.json` `.spec.json` `.data.json` | 404 | nginx 404，目录下无静态文档文件 |

**关键证据**：无头 Edge 渲染 `#/api-docs` 后，`<title>` = **登录**，且浏览器实际请求了
`assets/login-*.js`、`/gsm/platform/info`、`/um/get_public_key` —— 即路由守卫把未登录用户
踢到了登录页，文档内容一帧都没渲染。

### 常见 Swagger/OpenAPI 地址（全部失败）

| GET | HTTP |
|---|---|
| `/v3/api-docs`、`/v2/api-docs`、`/swagger-resources`、`/doc.html`、`/api-docs`、`/open/api-docs`、`/swagger-ui/index.html` | **404**（nginx 无此 location） |
| `/openapi/v3/api-docs`、`/openapi/v2/api-docs`、`/openapi/swagger-resources`、`/openapi/doc.html`、`/openapi/api-docs`、`/openapi/openapi.json` | **502**（nginx 代理到不存在的上游） |
| `/openapi/am/v3/api-docs`、`/openapi/am/v2/api-docs`、`/openapi/mc/v1/api-docs`、`/openapi/oc/v1/api-docs`、`/openapi/opencenter/v1/api-docs`、`/openapi/doc/v1/list` 等 | **403**（网关鉴权拦截，说明路由存在但需 token） |

nginx 路由特征：`/openapi/{svc}/{vN}/...`（≥4 段）才会转发到网关；`/openapi` 下 3 段以内
一律 502。所以 `/openapi/v3/api-docs` 这类"标准 swagger 路径"在这台机器上结构上就不可能存在。

### 免鉴权但可读的接口（无凭据，纯 GET）

| GET | HTTP | 返回 |
|---|---|---|
| `/gsm/platform/info` | 200 | `{"platform_name":"人工智能推理平台","platform_version":"{\"CRIP\":\"v3.8.2\",\"CRBPS\":\"v1.9.1\",\"SLS\":\"v1.1.2\"}","language":"zh-CN",...}` |
| `/um/get_public_key` | 200 | RSA `public_key`（登录密码加密用，说明网页登录是「用户名+密码」，前端用公钥加密） |
| `/mc/get_image?path=...` | 200 | 平台 logo/图标静态资源 |

→ 产品身份：**人工智能推理平台，CRIP v3.8.2 / CRBPS v1.9.1 / SLS v1.1.2**。可据此找厂商公开文档。

## 2. 认证方式（从响应/前端包推断，未能从文档确认）

1. 网页会话登录：`/um/get_public_key` 取 RSA 公钥 → 前端加密密码 → 登录接口（未调用）。
2. 开放 API：`POST /openapi/mc/v1/authenticate`，body `{"app_id":"...","app_secret":"..."}`，
   返回 `{"accessToken":"userToken=..."}`，后续带 `Authorization: Bearer {accessToken}`。
3. 服务端 CORS 明确放行的鉴权头（nginx `Access-Control-Allow-Headers`）：
   `Authorization`、`AccessToken`、`Token` —— 三种头名都接受。
4. `GET /openapi/mc/v1/authenticate` 返回 **500**（而不是 403），说明该路径在网关鉴权白名单里，
   只是方法不对（应为 POST）——**这是唯一一个能确认"存在且免鉴权"的 /openapi 路由**。
5. 前端配置里有权限键：`open_api_docs`、`open_center_interface_doc`、`open_center_free_login`、
   `open_center_third_app`、`open_center` —— 文档页属于「开放中心」菜单，**按账号权限开关**，
   即使登录，也要该账号有 `open_api_docs` 权限才能看到接口文档。

## 3. 接口清单

**注意：无法给出完整清单。** 文档被登录+权限双重拦截，`/openapi/**` 未鉴权时一律 403，
无法通过状态码区分"存在/不存在"的路径，因此不能暴力枚举。

### 可确认存在的（按行为证据）

| 方法 | 路径 | 用途 | 证据 |
|---|---|---|---|
| POST | `/openapi/mc/v1/authenticate` | app_id/app_secret 换 token | GET 返回 500 而非 403，白名单路由 |

### 已知可用（来自本项目 `ai-video-box` skill 记录，本次未复验，现均 403）

分组按用途归类（skill 原表未分组，此处按语义归类，**分组是我的推断，非文档原文**）：

**算法**
- `GET /openapi/am/v1/algorithm/config/list` — 算法配置列表（14 种算法）

**任务**
- `GET /openapi/vam/v1/stream/jobs` — 视频流分析任务
- `POST /openapi/vam/v1/image/analyze/jobs` — 创建图片分析任务

**结果**
- `POST /openapi/vam/v1/image/analyze` — 单张图片同步分析（直接返回识别结果）

**设备/其他**
- `GET /openapi/usm/v1/camera/list` — 摄像头列表（12 路）
- `GET /openapi/vam/v1/service/detail` — 服务状态

**事件 / 抓拍 / 统计**：无任何可确认的端点。这三类（告警事件列表、抓拍图 URL、统计聚合）
大概率在 `/openapi/vam/...`、`/openapi/am/...` 或某个 `/openapi/ev/`、`/openapi/stat/` 服务下，
但**无法在未登录状态下确认**。

## 4. 「只取分析结果」需要哪些接口 — 判断

最小链路：
1. `POST /openapi/mc/v1/authenticate`（app_id + app_secret）→ accessToken
2. `GET` 任务/结果查询接口（视频流任务：`/openapi/vam/v1/stream/jobs`）
3. 结果明细 / 抓拍图：**未知，必须查文档**
4. 若只需"跑一次图片并拿结果"，`POST /openapi/vam/v1/image/analyze` 一步到位，最省。

风险点：如果"分析结果"指历史事件+抓拍图，那么抓拍图通常是另一个带签名的图片接口
（类似 `/mc/get_image?path=...` 这种 path 参数式），需要文档确认参数与鉴权。

## 5. 明确无法读取的部分

- `/openapi/**` 的任何文档 JSON：403，需 token。
- API 文档 UI：重定向登录，需账号 + `open_api_docs` 权限。
- 无 `/v3/api-docs`、`/swagger-resources`、`/doc.html`、knife4j 等任何公开 swagger 端点。
- 无法通过前端 JS 包获取接口表：主包（58 个 chunk，已全量下载分析）只含登录/布局/UI 库，
  业务页面是登录后按动态路由加载的，未登录不可达；全量 chunk 中 `openapi` 出现 0 次，
  仅 1 处 `/am/algorithm/large_file_upload` 字符串。

## 6. 建议下一步（需你决策，我没有执行）

- 方案 A：走 `POST /openapi/mc/v1/authenticate`（skill 里已有 app_id/app_secret）拿 token，
  再 GET 文档接口——但这违反本次"不调登录/写接口"约束，需要你明确授权。
- 方案 B：用有 `open_api_docs` 权限的账号在浏览器登录后，人工导出文档页（F12 看
  Network 里文档数据请求的真实 URL），最稳。
- 方案 C：按产品名 "人工智能推理平台 CRIP v3.8.2" 找厂商公开开放平台文档。

## 附件（侦察留痕）

`_apidoc_probe/` 下有：`doc_hash.html`（SPA 外壳）、`entry.js` + `assets/`（58 个 chunk）、
`netlog.json`（无头浏览器完整网络日志）、`dump.html`（渲染后 DOM，title=登录）。
