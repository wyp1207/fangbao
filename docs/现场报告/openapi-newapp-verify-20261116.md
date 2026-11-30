# 新开放平台凭据验证报告 — 192.168.1.169:8081

时间：2026-11-16 11:44:51 (+08:00)
方式：只读。全程仅 1 次 POST（`/openapi/mc/v1/authenticate`），其余未发任何请求。
凭据：新 app_id `qmPIEP***ILb`（secret 不记录、不落盘），旧 app_id `E2YCTr***aUF`（来自 ai-video-box skill）。

## 一句话结论

**新凭据在认证这一步就被拒绝：HTTP 401，errorCode `210020029`，提示 app_id/app_secret 认证失败。**
没有拿到 accessToken，后续文档类 / 业务类 / 结果类 GET 全部无法执行；本次未产生任何 token，也未落盘任何密钥。

## 1. 认证结果（唯一的 POST）

| 项 | 值 |
|---|---|
| POST | `/openapi/mc/v1/authenticate` |
| body | `{"app_id":"qmPIEP***ILb","app_secret":"***"}` |
| HTTP | **401** |
| 耗时 | 93 ms |
| 响应体结构 | `{"data":{"errorCode":210020029,"errorMsg":"app_id,app_secret 认证失败，请确认后重试。"}}` |
| token 字段 | **不存在**（无 accessToken / token / data.accessToken） |

关键判读：

- 401 + `210020029` 是「**凭据本身被拒**」，不是「没带 token」。平台未认证的 GET 用的是另一个码
  `210020027`（"用户身份未认证或者认证信息过期"）+ HTTP 403，两者含义不同。
- 返回体是平台自己的 JSON（`errorCode/errorMsg` 包在 `data` 里），不是 nginx 502/404，
  说明请求确实打到了网关并进入认证逻辑，**不是路径写错、不是服务不通**。
- 同时 GET `/gsm/platform/info` 返回 **200**，`platform_version = CRIP v3.8.2 / CRBPS v1.9.1 / SLS v1.1.2`，
  与旧侦察同一台盒子、服务健康 → 401 不是宕机导致。
- 请求形状与历史上验证可用的完全一致：`ai-video-box` skill 的 `scripts/bridge.py` 就是
  `httpx.post(f"{BASE}/mc/v1/authenticate", json={"app_id":..., "app_secret":...})`，
  旧 app_id `E2YCTr***aUF` 曾用它换到 `{"accessToken":"userToken=..."}`。
  所以「字段名写错」这一解释基本可以排除。

### 与旧 app_id 的权限对比

**无法做同类对比，因为新 app_id 根本没通过认证。** 这不是「权限更少」，而是「身份不成立」：
旧 app_id 至少能认证并 GET 算法/摄像头/任务列表；新的连 token 都拿不到，权限面为 0。

## 2. 文档类接口（步骤 2）— 未执行

无 token，按约束不能裸测（裸测只会得到与旧侦察相同的 403/210020027，无法反映该 app 的权限），
故以下 6 个 GET 一枪未发：

| 路径 | 结果 |
|---|---|
| `/openapi/oc/v1/doc/list` | 未测（无 token） |
| `/openapi/doc/v1/list` | 未测（无 token） |
| `/openapi/oc/v1/doc/tree` | 未测（无 token） |
| `/openapi/oc/v1/interface/list` | 未测（无 token） |
| `/openapi/oc/v1/api/list` | 未测（无 token） |
| `/openapi/mc/v1/doc/list` | 未测（无 token） |

已知基线（上次侦察，无凭据）：这些路径全部 **403 / 210020027**，说明路由存在、被网关鉴权拦截；
文档页是登录后 SPA 路由，且前端权限键里有 `open_api_docs`、`open_center_interface_doc`。

## 3. 业务接口（步骤 3）— 未执行

`/openapi/am/v1/algorithm/config/list`、`/openapi/usm/v1/camera/list`、
`/openapi/vam/v1/stream/jobs` 均未测（无 token）。

## 4. 结果/事件候选（步骤 4）— 未执行

12 个候选路径均未测（无 token）。候选清单留档，供拿到有效 token 后一次性跑：

```
/openapi/vam/v1/analyze/records
/openapi/vam/v1/analysis/results
/openapi/vam/v1/result/list
/openapi/vam/v1/results
/openapi/vam/v1/record/list
/openapi/vam/v1/event/list
/openapi/vam/v1/alarm/records
/openapi/vam/v1/picture/list
/openapi/vam/v1/image/records
/openapi/vam/v1/stream/jobs/records
/openapi/vam/v1/analyze/tasks
/openapi/vam/v1/statistics
```

## 5. 结论与下一步

**这个 app_id 既看不到文档，也拿不到结果——它在认证阶段就失败了。**

优先排查（按可能性排序）：

1. `app_secret` 是否复制完整/是否被重置（控制台里重新生成一次）。
2. 该应用是否已**启用**、是否绑定了调用方 IP 白名单（本机出口 IP 不在白名单也会是"认证失败"）。
3. `app_id` 是否属于这台盒子（是否给成了另一套环境的开放平台应用）。
4. 应用是否被停用/删除。

如果凭据确认无误仍然 401，那么**必须换有 `open_api_docs` 权限的账号（网页登录后导出文档）或直接找厂商文档**——
app_id/app_secret 这条开放 API 通道在当前状态下无解。

## 6. 合规声明

- 仅 1 次 POST，且只发给 `/openapi/mc/v1/authenticate`；未调用 `/login`、未提交表单、未调用任何建任务/启停算法/改配置接口。
- 未获得 token；脚本内 token 只存在于进程内存，未打印、未写文件；secret 通过环境变量传入，未写入源码或报告。
- 除认证外仅发 1 个公开 GET（`/gsm/platform/info`）作存活对照。
