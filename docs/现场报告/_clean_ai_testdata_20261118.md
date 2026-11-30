# AI 测试数据清理 · 执行记录（2026-11-18 16:37–16:47）

清理目标：只删测试/回放产生的行，保留真实 15:55 数据；先备份后删除。
**结论：生产清理完全符合预期（ai_result 1→0、alarm 284→283、work_order 190→189，stats 全 0）；
本机在 16:40 完成清理（172→158 / 268→264 / 212→211），但 16:43 起另一个"200 条演示数据"任务
在同一库追加了 200 条 demo 行，当前本机统计为 210/304/211（详见第 4 节）。**

---

## 1. 生产 192.168.8.40（MySQL jcrob）

### 1.1 备份

| 项 | 值 |
|---|---|
| 路径 | `/home/ZeroStack/jcrob/backups/ai_testdata_20261118163854.sql` |
| 大小 | 8,836 B（非空） |
| sha256 | `2474174c6a0ba18e73b3ac3fd0afeb9da9253071bf75b1a6e8b291dcf1dbe057` |
| 内容 | 3 条 INSERT，各 1 行：`work_order` VALUES (190)、`alarm_record` VALUES (285)、`ai_result` VALUES (1) |
| 形式 | `mysqldump --no-create-info --skip-add-drop-table --complete-insert --skip-extended-insert --single-transaction`（只含数据行，可直接 `mysql jcrob < 文件` 回灌，不会 DROP 表） |

### 1.2 删除前后计数

| 表 | 删除前 | 删除后 | 期望 |
|---|---|---|---|
| `ai_result` | 1 | **0** | 0 ✅ |
| `alarm_record` | 284 | **283** | 283 ✅ |
| `work_order` | 190 | **189** | 原数-1 ✅ |

删除语句（单事务，子表优先）：`delete from work_order where id=190` → `delete from alarm_record where id=285`
→ `delete from ai_result where id=1`，`row_count()` 均为 1，`DELETE_RC=0`。
残留检查：三张表按 id 复查均为 0 行。

### 1.3 外键情况

生产 MySQL **没有任何外键约束**（`information_schema.key_column_usage` 中 referenced_table_name 非空的行为 0，
ai_*/alarm/work_order 全部靠应用层维护），因此不存在外键报错；仍按"工单→告警→结果"的依赖顺序删除。
`ai_review`/`ai_sample_label` 引用 result_id=1 的行数均为 0，无需连带删除。

### 1.4 页面 / API 核对

| 项 | 结果 |
|---|---|
| `/health` | 200 |
| 登录 | 200 |
| `GET /api/v1/ai/results/stats` | 200 `{"total":0,"today":0,"p1":0,"p2":0,"by_camera":[],"by_algorithm":[]}` |
| `GET /api/v1/ai/results?limit=5` | 200 `{"total":0,"items":[]}` |
| `/ai-results` 页面 | 200，KPI「总数 0 / 今日 0 / P1 0 / P2 0」，表格空态「等待 .170 回调」，无 JS 异常（仅登录前 `/auth/me`、`/settings` 401，属正常） |

截图：`_deploy_ai/prod_ai_results_after_clean.png`（1440×900）。

### 1.5 保留未动

- `alarm_record` 中仍有 2 条 `ai_meter`（id 4、5，2026-10-22），与本次 AI 回调无关，按要求保留。
- 生产 `ai_images/callback/20261118/285631b6….jpg` 证据图文件未删（只清了库行）。

---

## 2. 本机 SQLite `server/data/app.db`

### 2.1 备份（删除前，16:39:10）

| 项 | 值 |
|---|---|
| 主备份 | `server/data/app.db.bak-clean-20261118-163910`（38,428,672 B） |
| 方式 | SQLite online backup API（含 WAL 内容的一致快照，服务在线时安全），`pragma journal_mode=delete`，`quick_check=ok` |
| sha256 | `4b900614e49183357d684d694f849f9d4107f09aee86b8a8edbd961651357182` |
| 备份时计数 | ai_result 172 / alarm_record 268 / work_order 212（与库内实时一致） |
| 原始文件副本 | 同目录 `.raw` / `-wal.raw`（4,173,592 B）/ `-shm.raw` |

### 2.2 删除明细

删除前按 `select id,external_event_id,algorithm,ts,alarm_id,image_path from ai_result where id>=150` 逐行核对，
删除集合（14 行，全部命中 91%/92% 前缀规则，且都在 160–173 区间内）：

| id | external_event_id | 算法 | ts | alarm_id |
|---|---|---|---|---|
| 160 | 9100000000000000000 | 安全着装【工作服R】 | 15:55:30 | – |
| 161 | 9100000000000001000 | 安全帽识别 | 15:55:32 | 269 |
| 162 | 9100000000000002000 | 行人闯入 | 15:55:32 | 270 |
| 163–169 | 9100000000000003000–09000 | 着装/行人闯入 | 15:55:26–34 | – |
| 170 | 9200000000000000000 | **吸烟识别** | **16:15:31** | 272 |
| 171 | 9200000000000001000 | **吸烟识别** | **16:15:32** | 273 |
| 172 | 9200000000000002000 | **吸烟识别** | **16:15:33** | – |
| 173 | 9200000000000003000 | **吸烟识别** | **16:15:34** | – |

连带删除：

- `alarm_record` id 269（ai_安全帽识别, warn）、270（ai_行人闯入, critical）、272、273（ai_吸烟识别, warn）→ 4 行
- `work_order` id 211（`WO-20261118-211`，source=alarm, source_id=270，告警 270 自动建单）→ 1 行

未连带删除：alarm 271（loc_lost）及 work_order 212（source_id=271）为真实机器人告警，保留。

### 2.3 删除前后计数（16:40 实测）

| 表 | 删除前 | 删除后 |
|---|---|---|
| `ai_result` | 172 | **158**（-14） |
| `alarm_record` | 268 | **264**（-4） |
| `work_order` | 212 | **211**（-1） |

### 2.4 保留的真实数据

- id **150–159** 共 **10 行**（15:55:26–15:55:34，camera 13 `dog-云台`），`image_path` 全部非空，
  磁盘文件全部存在（292–337 KB，合计 3,223,857 B）。
- 删除后复查：`ts like '2026-11-18 16:15%'` = 0 行；`algorithm like '%吸烟%'` 且 16:15 = 0 行；
  `external_event_id like '91%' or '92%'` = 0 行；`quick_check=ok`。

### 2.5 8000 重启与接口核对

- 隐藏重启：`python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`（旧 pid 5008 → 新 pid 14568，`-WindowStyle Hidden`），`/health` 200。
- 16:41 清理后（演示数据写入前）实测：
  `GET /api/v1/ai/results/stats` → `{"total":158,"today":10,"p1":0,"p2":0}`；
  `GET /api/v1/ai/results?limit=500` → 158 条，id 2–159，无 16:15 吸烟行、无 91/92 前缀行；
  150–159 十条 `has_image=true`。

---

## 3. 外键错误

- 生产：无外键约束，**0 错误**。
- 本机：`ai_result`/`alarm_record`/`work_order` 的 `pragma foreign_key_list` 均为空，删除无报错。

---

## 4. ⚠ 并行任务追加了 200 条演示数据（非本次删除）

16:43–16:45 另一个任务（`_demo200/`，README 自述"按父任务授权"）在本机同一库写入演示数据：

- `ai_result` +200 行：`source_id=99`、`external_event_id=demo-0001…demo-0200`，**id 160–359**（复用了刚清空的 160–173）
- `alarm_record` +40 行：**id 272–311**（复用了刚清空的 272/273 号段）
- 同一任务另删除了 148 条 11/16–17 的历史行（消防通道 78、人员计数 64、snapshot 3、车辆违停 2、intrusion 1），**非本次操作**
- 该任务自带清理脚本 `_demo200/cleanup_demo_200.ps1`（清理后回到 10 行 / 264 告警，与本次清理后的基线一致）

因此本机当前快照为：**ai_result 210（10 真实 + 200 演示）/ alarm_record 304 / work_order 211**，
`quick_check=ok`，10 条真实行及其图片完好。本次未删除任何演示数据，以免破坏并行演示任务。

> 注意：若按 id 复核 272/273，现在看到的是演示告警（`ai_安全着装【工作服R】`/`ai_火焰识别`），
> 原 272/273（`ai_吸烟识别`）已于 16:40 删除；269/270 仍为空号。

---

## 5. 回滚

- 生产：`docker exec -i jc-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" jcrob' < /home/ZeroStack/jcrob/backups/ai_testdata_20261118163854.sql`
- 本机：停 8000 → 用 `server/data/app.db.bak-clean-20261118-163910` 覆盖 `app.db`（并删除 `-wal`/`-shm`）→ 重启。

## 6. 复现命令

```bash
# 生产（只读复核）
docker exec -i jc-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N -B jcrob -e "
 select (select count(*) from ai_result),(select count(*) from alarm_record),(select count(*) from work_order);"'
```
