# AI 盒子只读测量报告（.170 / .169）

- 时间：2026-11-17 10:1x（Asia/Shanghai）
- 方式：paramiko SSH，`root`/`admin`，每台**首次尝试即通过**；后续会话复用已确认凭据，无失败尝试、无锁号风险
- 约束遵守：未安装软件、未改配置、未启停容器/任务；仅 `free/lscpu/docker stats/ps/dmesg/df/ls/lsmod/which/docker logs/docker inspect/docker info/cat`
- 平台：两台同为 openEuler 24.03 LTS / kernel 5.10.47 / aarch64 / Cortex-A55，**Corerain（鲲云）CAISA 方案**（内核参数 `mmz_allocator=corerain`，模块 `corerain_pcie_ep`）

## 1. free 明细（MB）

| 项 | .170 | .169 |
|---|---|---|
| total | 5481（MemTotal 5,613,476 kB = 5.353 GiB） | 3989（MemTotal 4,085,260 kB = 3.896 GiB） |
| used | 3569 | 2501 |
| free | 66（用户观察到的 55 属同一量级波动） | 64 |
| shared | 119 | 83 |
| buff/cache | 2052（Buffers 625 / Cached 1257） | 1594（Buffers 538 / Cached 935） |
| available | **1912（≈35%）** | **1488（≈36%）** |
| swap | 0 / 0 / 0（无 swap） | 0 / 0 / 0（无 swap） |
| AnonPages | 2,342,264 kB | 2,050,488 kB |
| CommitLimit / Committed_AS | 2,806,736 / **22,573,036 kB** | 2,042,628 / **16,690,880 kB** |
| CmaTotal / CmaFree | 86,016 / 4,132 kB | 86,016 / 1,520 kB |

## 2. CPU

| | .170 | .169 |
|---|---|---|
| nproc | 24 | 12 |
| 拓扑 | 3 cluster × 8 core | 2 cluster × 6 core |
| 型号 | ARM Cortex-A55 r2p0，BogoMIPS 400 | 同上 |

## 3. docker stats Top5（内存）

**.170**（20 个容器全部运行）
| 容器 | MemUsage | 限额 | CPUPerc |
|---|---|---|---|
| gpfas | 486.2 MiB | 3 GiB | **132.71%** |
| ai-algorithm-manager | 296.1 MiB | 1 GiB | 0.13% |
| zlmedia | 227.5 MiB | 1 GiB | 6.77% |
| mysql | 209 MiB | 2 GiB | 0.62% |
| universal-stream-manager | 153.8 MiB | 1 GiB | 0.00% |

容器内存合计 ≈ 2.14 GiB。

**.169**（19 运行 / 20 总数，`yolo-inference` 处于停止态）
| 容器 | MemUsage | 限额 | CPUPerc |
|---|---|---|---|
| gpfas | 327.7 MiB | 3.896 GiB | 10.12% |
| ai-algorithm-manager | 279.8 MiB | 650 MiB（**43%**） | 0.41% |
| mysql | 190.7 MiB | 800 MiB | 0.35% |
| zlmedia | 157.1 MiB | 800 MiB | 4.67% |
| cr-product-manager | 140.4 MiB | 3.896 GiB | 0.20% |

容器内存合计 ≈ 1.78 GiB。

## 4. 内存最高进程

- .170：`gpfas` PID 4512，RSS **269,904 kB（263.6 MiB）**，%MEM 4.8，CPU 累计 20545 分钟（20.2% 当前）
- .169：`mysqld` PID 531191，RSS **215,632 kB（210.6 MiB）**，5.2%；次为 `gpfas` 203,868 kB
- 其他大户：`MediaServer` 224 MB（.170）/157 MB（.169）、`universal_stream_manager` 163/142 MB、`rt_api_server` 98/76 MB

## 5. OOM 结论：**未发现 OOM**

- `dmesg -T` 可读（.170 5460 行 / .169 2730 行），`grep -i 'oom|killed process'` 两台均**无匹配**
- `journalctl -k`、`/var/log/messages` 同样无 oom-kill 记录
- `docker inspect` 全部 40 个容器：`OOMKilled=false`
- 但重启次数偏高（非 OOM，属应用崩溃/健康检查）：.170 `vision-analysis-module` 59、`callback-handler` 55、`smart-link-solution` 44、`universal-stream-manager` 21、`analysis-data-worker` 11；.169 `smart-link-solution` 66、`vision-analysis-module` 21、`callback-handler` 19
- .170 `mysql`：OOMKilled=false、restarts=0；日志显示 2026-11-17 03:00:05(+08) **正常 Shutdown complete**，03:00:08 由 Entrypoint 重新启动 → 是**计划/手动重启**，不是 OOM 崩溃

## 6. 加速卡信息

- `/dev` 中**没有** `cai*/npu*/nvidia*`；只有 `/dev/dri/card0`（DRM 显示，226:0）、SoC 编解码 `/dev/ve0,ve1`、`vpu-decoder0-3`、`jpu0,jpu1`、`sp0/sp1`
- `lsmod | grep -i cai` 无结果；厂商模块实为 `corerain_pcie_ep`（PCIe EP 形态加速卡），`snd_usb_caiaq` 是无关的 USB 音频模块
- 厂商工具：`cainfo` / `cai-smi` / `npu-smi` / `nvidia-smi` **均不存在**（`which` 全部落空）→ 无法读取加速卡版本号与实际显存/内存占用，只能读内核暴露的预留布局
- 内核 `mmz` 预留（cmdline）：

| | .170 | .169 |
|---|---|---|
| CODEC0 | 0x5_6000_0000, 2560 M | 0x5_0000_0000, 1024 M |
| AI 区 | **AI1 0x8_0000_0000 8192 M + AI2 0xC_0000_0000 8192 M（共 16 GiB）** | **AI0 0x5_4000_0000 3072 M（3 GiB）** |
| SP0/SP1 | 0x3_FF00_0000 4 M / 0x3_FF80_0000 4 M | SP0 4 M |

- 设备节点：.170 另有 `te0/te1`（加解密）、`rbmem`；.169 的 `iomem` 可见第三组 PCIe 控制器 `pcie@04800000` / `PCI Bus 0002:01`（加速卡挂载点）

## 7. 磁盘

| | / (overlay) | /data |
|---|---|---|
| .170 | 4.9G，用 2.8G，剩 1.9G，**60%** | 938G，用 147G，剩 745G，17% |
| .169 | 4.9G，用 4.9G，剩 **0**，**100% 满** | 938G，用 336G，剩 555G，38% |

## 8. 结论

1. **.170 的 5.4G 是主机内存，不是加速卡内存。** `free` 的 5481 MB 与 `MemTotal 5,613,476 kB`、`docker info: Total Memory 5.353GiB` 三处一致，是 CPU 侧 DDR 的可用量。加速卡内存是**另一块**，由 Corerain 的 mmz 单独管理（AI1 8G + AI2 8G，另 CODEC 2.5G），映射在 32 GB / 48 GB 高地址、经 PCIe EP 访问，`free`、`docker stats`、`ps` 都统计不到。
2. **free 只有 55~66 MB 属正常现象**，不代表内存耗尽：`MemFree` 只算"完全未被使用"的页；内核把全部空闲 RAM 拿去做 page cache（buff/cache 2052 MB），工作集 anon 约 2.34 GB。真实余量看 `available ≈ 1912 MB（35%）`。真正的风险点是 **swap=0** 且 **Committed_AS 22.5 GB ≫ CommitLimit 2.7 GB**（overcommit 严重），一旦突发大块申请会直接 OOM-kill；`gpfas`（486 MB、CPU 132%）是首要观察对象。
3. **.169 并不更宽裕：它的内存更小**——3.896 GiB vs .170 的 5.353 GiB（少约 1.46 GiB），可用 1488 MB 与 .170 的 1912 MB 同量级偏低；accelerator 侧也只有 3 GiB（AI0）。更紧迫的问题在磁盘：**.169 根分区 100% 满（0 可用）**，属于随时会写失败/服务异常的状态，优先级高于内存。
