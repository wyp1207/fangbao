# 评审：任务事件时间线 + 人工巡检页修复

## 背景
- 平台：FastAPI + SQLAlchemy + SQLite/MySQL，Vue3；任务下发已有 VDA5050 风格状态、预检、幂等、重试、看门狗。
- 本次新增 `task_event` 表：run_id/seq/kind/message/data_json/actor/created_at；seq 按 run max+1。
- 事件落点：created、dispatched、paused、resumed、cancelled、step_retry、done、failed；`safe_log` 失败不影响主流程。
- API `GET /task-runs/{id}/events`；前端详情时间线。
- 修复 `Inspection.vue` 被合并坏的模板（重复弹层、提前 `</template>`、`<p>` 未闭合），并把 task-templates/task-runs/inspection 三页标记 real。
- 测试 315 passed；本机 Playwright 通过。

## 请评审（各 600 字内）
1. `task_event` 的 seq=max+1（无唯一约束）在单 worker 下是否可接受？多 worker 前必须补什么？
2. 事件写失败用 SAVEPOINT 回滚、主流程继续，是否合理？会不会丢审计？
3. 事件表会不会无限增长？保留/归档策略怎么定？
4. 任务状态机还缺哪些关键事件或校验（对照 VDA5050/Open-RMF）？
5. 人工巡检页修复方式是否留下结构隐患？该页还缺什么（检查项/拍照/签字/异常转工单）？
6. 只改 3 件事的话，改哪三件？

要求：具体、可执行；不要泛泛而谈。
