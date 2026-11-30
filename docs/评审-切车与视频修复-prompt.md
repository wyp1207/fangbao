# 代码评审请求：4 处前端修复（ponytail 视角）

项目：Vue3 + TS 前端（`web/`），FastAPI 后端（`server/`）。请用"最小正确改动、复用优先、不造轮子"的标准评审下面 4 处修复，指出**过度设计、重复实现、遗漏的调用方、边界 bug**。

## 1. 切机器人联动（`web/src/stores/robot.ts`、`web/src/pages/Dashboard.vue`）
```ts
setDevice(id) {
  this.stopWs()
  this.deviceId = id
  this.snapshot = null
  this.maps = []
  this.currentMap = ''
  refresh(); loadMaps(id); startWs()
}
```
Dashboard `onDevice` 额外：重载视频、环境、云台开关、视频健康、趋势、能力、任务、消息，清轨迹/弹窗，重建定时器；`onSite` 直接调 `onDevice`。
2D 底图/点位从写死 `deviceId=1` 改为当前设备；Twin 加 `:key="deviceId-currentMap"` 强制重建。

## 2. 换流（Dashboard `openPick`）
点「换流」打开弹窗，列出 `go2rtc` 可用流 + 当前设备的视频源；为空时 toast 提示去设备管理添加。

## 3. 更换地址 500
`PATCH /videos/{id}` 收到的是打码后的 URL（`admin:***@`），需要还原真实密码或保留原值。修复后：合法 URL 200；非法 400 带中文原因；不能 500。

## 4. 预置位（云台）
海康 ISAPI 预置位编号 1–256。原来自动取下一个空号 + 只输名字；改为弹窗「编号（默认下一个空号）+ 名称」，编号已存在则确认覆盖；列表显示「1 · 泵房机位」；相机不可达时明确报错，不假装成功。

## 请回答（600 字内，结论优先）
1. 这 4 处里哪一处**不该写**（标准库/现有工具/更简单做法已覆盖）？
2. 有没有**重复实现**（项目里已有可复用的函数/组件）？
3. `setDevice` 里 `stopWs/startWs` 与定时器的交互有没有竞态或漏清？
4. 预置位模型是否应该落到平台数据库（而不是只依赖相机）？给出最小方案。
5. 这 4 处最容易漏掉的**兄弟调用方**是哪些？
