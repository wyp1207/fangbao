# 192.168.1.65 只读配置快照（DS-2CD1245-LA）

- 时间：2026-11-17 11:42–11:46（Asia/Shanghai）
- 方式：HTTP GET + Digest（MD5/qop=auth）**只读**；全程未发 PUT/POST/DELETE，未改任何配置
- 凭据：从环境变量注入脚本，未落盘、未打印、未出现在命令行
- 设备：DS-2CD1245-LA，SN `DS-2CD1245-LA20260429AACHGU0273419`，firmware `V5.8.30 build 260325`，encoder `V7.3 build 251015`，MAC `8c:22:d2:9a:e1:7d`，通道名「实验室室外测试」，视频制式 PAL
- 产物目录：`rtsp_frames/cfg65_20261117/`（原始 XML、草案 XML、JSON 证据）

---

## 0. 结论速览

1. **101 现在就是 2560×1440，但编码是 H.265**。所以要做的其实只有一件事：`H.265 → H.264`。分辨率不用动（改了反而会降规格）。
2. **102 上限是 768×432 / 640×480**（capabilities 只给这几种），**做不到 2560×1440**，别按 4MP 规划子码流。
3. **时间模式是 manual**，NTP 服务器字段里存着 `hik-time.ys7.com:123`，但因为 manual，这个字段当前**不生效**。
4. **改码流不会提高抓图分辨率**：`/ISAPI/Streaming/channels/101/picture` 实测固定出 640×360，指定 704×576/720p/1080p/1440p 一律 `503 Device Busy`。平台要 4MP 静图只能走 RTSP 解码抽帧。
5. **网口自报 10 Mbps / 半双工**（`speed=10, duplex=half`）。H.264 4MP@25 若要保住画质得 4–6 Mbps，这条链路会顶到天花板，切 H.264 前建议先修链路。

---

## 1. 101 / 102 当前编码参数（`GET /ISAPI/Streaming/channels/101|102`，原始 XML 已存）

| 项 | 101（主码流） | 102（子码流） |
|---|---|---|
| channelName / enabled | 实验室室外测试 / true | 实验室室外测试 / true |
| videoCodecType | **H.265** | **H.265** |
| 分辨率 | **2560 × 1440** | **640 × 360** |
| maxFrameRate | 2500（= **25 fps**） | 2500（= **25 fps**） |
| 码控 | CBR | CBR |
| constantBitRate | 3072 kbps | 512 kbps |
| GovLength / keyFrameInterval | **50 帧 / 2000 ms**（25fps 下 = 2 s GOP） | 50 帧 / 2000 ms |
| fixedQuality | 60 | 60 |
| Profile | H265Profile = Main | H265Profile = Main |
| SVC | **enabled=true, mode=manual** | 无此节点（不支持） |
| SmartCodec（H.265+） | **enabled=true** | 无此节点 |
| smoothing / vbrAverageCap | 50 / 2048 | 50 / 512 |
| snapShotImageType | JPEG | JPEG |
| PacketType | PS, RTP | PS, RTP |
| 传输 | RTSP/HTTP/SHTTP，单播 RTP/TCP，组播 dest 0.0.0.0:8860(v)/8862(a) | 同，组播 8866(v)/8868(a) |
| 鉴权 | digest + MD5 | digest + MD5 |
| 音频 | **enabled=true，G.711alaw**，audioInputChannelID=1 | **enabled=true，G.711alaw**，audioInputChannelID=1 |

设备只有 101/102 两个通道（`GET /ISAPI/Streaming/channels` 确认）。

### 实测交叉验证（ffprobe 拉 RTSP，只读）

| 通道 | 实际 codec | 实际分辨率 | 实际帧率 | profile | 10 s 平均码率 |
|---|---|---|---|---|---|
| 101 | hevc (H.265) | **2560×1440** | 25/1 | Main | ≈ **1410 kbps** |
| 102 | hevc (H.265) | 640×360 | 25/1 | Main | ≈ **437 kbps** |

- 音频流实测 `pcm_alaw, 8000 Hz, mono, 64 kbps`，与 G.711alaw 一致。
- 说明：配置写 CBR 3072，实测只有 ≈1.4 Mbps —— 海康的 CBR 在静态场景下是"上限式"行为，不是恒定填满。做带宽预算时按配置值算上限，按实测值算常态。

### capabilities 给出的可选范围（决定草案能写什么）

| 字段 | 101 | 102 |
|---|---|---|
| videoCodecType | **H.264, H.265**（H.264 可用） | H.264, H.265 |
| 宽 × 高 | 1280/1920/2560 × 720/1080/1440 | **768/640 × 432/360/480** |
| constantBitRate | 32–8192 | 32–8192 |
| maxFrameRate | 2500…6（25 为当前） | 同 |
| GovLength | 1–400 | 1–400 |
| keyFrameInterval | 40–16000 | 40–16000 |
| H264Profile | Baseline / Main / High | Baseline / Main / High |
| 音频 | G.711alaw, **AAC** | G.711alaw, AAC |

---

## 2. 时间配置（`GET /ISAPI/System/time` + `/capabilities`）

```xml
<Time version="2.0" xmlns="http://www.hikvision.com/ver20/XMLSchema">
  <timeMode>manual</timeMode>
  <localTime>2026-11-17T11:42:48+08:00</localTime>
  <timeZone>CST-8:00:00</timeZone>
</Time>
```

- **timeMode = manual**（手动），不是 NTP。
- **timeZone = CST-8:00:00**（UTC+8），正确。
- 读数时相机时间 11:42:48，本机约 11:42:4x，**偏差在秒级**（本次手动校准过，不代表长期不漂）。
- capabilities：`timeMode opt="NTP,manual"`、`timeType opt="UTC"` → 支持切 NTP，本次未切。

## 3. NTP 字段（`GET /ISAPI/System/time/ntpServers/1`）

```xml
<NTPServer>
  <id>1</id>
  <addressingFormatType>hostname</addressingFormatType>
  <hostName>hik-time.ys7.com</hostName>
  <portNo>123</portNo>
  <synchronizeInterval>1440</synchronizeInterval>   <!-- 分钟 = 24h -->
</NTPServer>
```

- 服务器填的是海康萤石云 NTP `hik-time.ys7.com:123`，同步周期 1440 min。
- **因为 timeMode=manual，这条 NTP 记录只是"存着"，不会去同步**。要用必须先改 timeMode（属改配置，本次不做）。
- `GET /ISAPI/System/time/ntpTest` → **403 Invalid Operation**（本机型无该端点），所以没法用 ISAPI 让相机自己测 NTP。

## 4. 网络 / 网关 / DNS（`GET /ISAPI/System/network/interfaces`、`/interfaces/1/ipAddress`）

| 项 | 值 |
|---|---|
| 地址方式 | static |
| IP / 掩码 | 192.168.1.65 / 255.255.255.0 |
| **默认网关** | **192.168.1.1** |
| **DNS1** | **114.114.114.114** |
| **DNS2** | **223.5.5.5** |
| MAC | 8c:22:d2:9a:e1:7d |
| 链路 | autoNegotiation=true，**speed=10，duplex=half**，MTU 1500（⚠ 见风险） |
| UPnP / Zeroconf | false / true |

- `GET /ISAPI/System/network/DNS` → 403（本机型无此端点，DNS 就写在 ipAddress 里）。
- 平台侧拓扑（本机）：`192.168.1.175/24`（与相机同网段）+ `192.168.8.22/24`（默认路由 192.168.8.1）。所以 192.168.8.40 属于本机另一块网卡，相机侧要过去得经 192.168.1.1 路由。

---

## 5. NTP 可达性：本机实测 + 相机侧验证办法

### 本机实测（UDP/123 单包 SNTP，只读）

| 候选 | 结果 | 说明 |
|---|---|---|
| **192.168.8.40** | ❌ **超时（无应答）** | 该机**在线**（ICMP 通、22/80 开放），但 **UDP/123 不响应 → 目前不是可用 NTP 源** |
| **ntp.aliyun.com** | ✅ stratum 2 | 解析 203.107.6.88，本机相对它 **-0.87 s** |
| hik-time.ys7.com（相机里配的那个） | ✅ stratum 2 | 解析 101.71.30.225，本机相对它 -0.95 s |
| 192.168.1.1（相机网关） | ❌ 超时 | 网关不做 NTP |

**结论**：`192.168.8.40` 现在不能当 NTP 用（不是没开机，是没跑 NTP 或 123 被挡）；现成的可用源是 `ntp.aliyun.com`（公网）和相机里已填的 `hik-time.ys7.com`。

### 相机能不能到 NTP —— 本机无法直接证明的部分

相机没有 shell，ISAPI 也没有 ntpTest 端点，所以**"相机→NTP"这条链路只能间接验证**。本机看到的事实是：

- 相机网关 192.168.1.1 活着（1 ms），但本机在 1.x 网卡上**只有 /24 直连路由、没有默认路由**，所以从主机借 1.1 去 ping 8.x/公网是不通的 —— 这**不能**证明相机不通，只是主机没走那条路。
- 相机 DNS 填的是公网 114/223.5.5.5；本机用 114.114.114.114 查 `hik-time.ys7.com` 能正常解析 → 只要相机有出网，解析没问题。

### 建议的三步验证（都不改配置）

1. **最省事**：登录相机 Web/客户端 → 系统设置 → 时间 → NTP，填 `ntp.aliyun.com` 后点「测试」按钮（该测试只发包不保存；若必须点保存才能测，则先记下原始 XML 再点）。返回"测试成功/时间偏差 xx 秒"即通。
2. **抓包（最硬的证据）**：把 192.168.1.175 接在相机同网段的镜像口/或直接在 1.1 上抓：
   `tcpdump -ni any 'udp port 123 and host 192.168.1.65'`
   然后在相机上点 NTP 测试；看到 request + reply 双向包 = 通；只有 request 没有 reply = 被墙/路由不通。
3. **看时钟是否被拉回**：把 timeMode 切 NTP 后隔 2–3 分钟 `GET /ISAPI/System/time`，`localTime` 若跳到与 `ntp.aliyun.com` 一致（±1 s）即同步成功；长期不动就是没同步上。

> 若最终要用 192.168.8.40 做内网 NTP，需要先在那台机器上起 chrony/ntpd 并放通 123/udp，还要保证 192.168.1.1 有到 8.0/24 的路由。

---

## 6. 「改 H.264 + 2560×1440」最小 XML 变更草案（**仅草案，未 PUT**）

### 6.1 关键前提：分辨率已经达标，真改的只有编码

101 当前就是 `2560×1440`。**最小变更 = 2 行**（草案见 `DRAFT_put_ch101_H264_min.xml`）：

```diff
  <videoCodecType>H.265</videoCodecType>
+ <videoCodecType>H.264</videoCodecType>
  ...
  <H265Profile>Main</H265Profile>
+ <H264Profile>Main</H264Profile>
```

其余字段（2560/1440、CBR 3072、2500=25fps、GovLength 50、keyFrameInterval 2000、SVC、SmartCodec、音频 G.711alaw、组播端口…）**逐字保持原样**，因为 ISAPI 的 PUT 是**整篇替换**，不是打补丁 —— 少发的字段会被当默认值处理，所以只能"拿原 XML 改两行"。

完整草案（可直接作为 body）：`rtsp_frames/cfg65_20261117/DRAFT_put_ch101_H264_min.xml`

### 6.2 可选"推荐版"（`DRAFT_put_ch101_H264_rec.xml`，多改 3 处）

H.264 同码率画质不如 H.265，且 SmartCodec/SVC 是第三方解码器的主要坑，建议一起调：

| 字段 | 现值 | 推荐 | 理由 |
|---|---|---|---|
| constantBitRate | 3072 | **4096** | H.264 4MP@25 保画质需要更高码率；3072 会明显发糊 |
| SmartCodec.enabled | true | **false** | H.264+ 非标封装，盒子/第三方播放器常花屏、卡顿 |
| SVC.enabled | true | **false** | 多层编码增加解码端兼容风险，单层够用 |

> 若只要"能解、能看"，先上 min 版；画质或兼容出问题再上 rec 版。两版都**没有**改 102。

### 6.3 102 为什么不在草案里

102 capabilities 只允许 `768×432 / 640×360 / 640×480`，**物理上给不了 2560×1440**。要让 102 也 H.264，只需同样把 `videoCodecType` 换掉（其余不动），但分辨率上限仍是 640×480。

### 6.4 执行（将来真要改时）的规格

- `PUT http://192.168.1.65/ISAPI/Streaming/channels/101`
- Header：`Content-Type: application/xml`，Digest 鉴权
- Body：**完整** StreamingChannel 文档（如上，含 `<?xml ...?>` 和 `xmlns`）
- 预期：`200 OK` + `<ResponseStatus><statusCode>1</statusCode><statusString>OK</statusString>`；返回 4xx 时读 `subStatusCode`（`badParameters` / `invalidOperation`）
- `isSupportSmartCodeWithoutReStart=true` 说明 SmartCodec 改动免重启，但**切 codec 仍会让 RTSP 断流数秒**，客户端要能重连。

### 6.5 回滚方法（这是重点，改前必须做）

1. **改前已存原始 XML**：`rtsp_frames/cfg65_20261117/ch101.xml`（设备 11:43 的原始输出，逐字保存）。这就是回滚包。
2. 建议再存一份"基线证据"：`ffprobe` 输出 + 一张抓图（本次已有 `live_verify.json`、`snap101_default.jpg`）。
3. 回滚 = 把 `ch101.xml` 原样 PUT 回同一 URL，然后 `GET` 比对 + `ffprobe` 确认变回 `hevc 2560x1440`。
4. 若 PUT 失败导致通道异常：相机 Web UI 同页手动改回 H.265，或恢复出厂该通道设置（不建议整机恢复）。

回滚脚本骨架（**本次未运行**，供有权限时使用）：

```python
import requests
from requests.auth import HTTPDigestAuth

BASE = "http://192.168.1.65"
AUTH = HTTPDigestAuth("admin", "<密码从环境变量读>")   # 不要写死在文件里

def put_channel(xml_path, ch="101"):
    body = open(xml_path, "rb").read()
    r = requests.put(f"{BASE}/ISAPI/Streaming/channels/{ch}", data=body,
                     auth=AUTH, headers={"Content-Type": "application/xml"}, timeout=(4, 20))
    print(r.status_code, r.text[:300])
    return r

def get_channel(ch="101"):
    r = requests.get(f"{BASE}/ISAPI/Streaming/channels/{ch}", auth=AUTH, timeout=(4, 10))
    return r.text

# 改：put_channel("rtsp_frames/cfg65_20261117/DRAFT_put_ch101_H264_min.xml")
# 回滚：put_channel("rtsp_frames/cfg65_20261117/ch101.xml")
```

---

## 7. 风险

### 7.1 带宽（最高优先级）

- 相机自报链路 **10 Mbps / 半双工**。半双工意味着上下行抢同一条介质，实际可用大概 5–6 Mbps，且冲突会丢包。
- 现状 H.265：101 实测 1.4 Mbps（上限 3.0）+ 102 0.44 Mbps（上限 0.5）+ 音频 0.064×2 ≈ **2 Mbps**，链路上还算宽松。
- 切 H.264 4MP@25：同画质要 **4–6 Mbps**（CBR 4096 起），加 102 和音频就到 **4.6–6.6 Mbps** —— 正好压在半双工 10M 的实际天花板上。
- **建议**：先把网线/交换机口换成千兆自协商（`speed=10, duplex=half` 大概率是线序/口坏，正常应是 100/1000 full）；确认为 10M 半双工又必须上 4MP H.264 时，CBR 压到 4096 并把 102 降到 256–384 kbps 腾带宽。
- 提醒：CBR 是配置上限，实测常态只有一半左右；做预算按上限算，做体验按实测看。

### 7.2 盒子解码

- **4MP@25 H.264 的解码成本是 640×360 的约 24 倍像素量**。若 AI 盒子（192.168.1.169）现在拉的是 102 做推理，改 101 不影响它；若改成拉 101 做推理，CPU 解码（软解）要吃掉 2–4 核，帧率会掉。
- H.265 硬解支持看芯片：RK3568/3559、Hi3516/3519、Jetson 都行；较老的 Coral/国产盒子只认 H.264 —— 这大概就是要切 H.264 的原因。
- **SmartCodec（H.264+）是第三方解码的头号坑**：盒子/浏览器/FFmpeg 老版本会出现花屏、绿屏、只出第一帧。切 H.264 时建议直接 `SmartCodec.enabled=false`（rec 版已含）。
- SVC 开着会让同一路流多一层子码流，部分解码器会选错层；非必要就关（rec 版已含）。
- GOP 50 帧（2 s）对解码器友好，不用动；若盒子 seek/抓帧要求更快 I 帧，可降到 25（1 s），但码率会涨。

### 7.3 快照分辨率（预期落差最大的一条）

- 实测：`/ISAPI/Streaming/channels/101/picture` 和 `/102/picture` **都只给 640×360**（≈35.5 KB）。
- 指定 `?videoResolutionWidth/Height`：**640×480 可以**；704×576 / 1280×720 / 1920×1080 / 2560×1440 **全部 503 `statusCode=2 Device Busy`**。
- 本机型没有 `/ISAPI/System/Video/inputs/channels/1/snapshot`、`/ISAPI/Streaming/channels/101/snapshot`、`.../picture/capabilities`（均 403 invalidOperation），**没有可通过 ISAPI 调的抓图分辨率开关**。
- 含义：**把码流改成 H.264/2560×1440 不会让抓图变成 4MP**。平台如果要 4MP 静图，必须从 101 的 RTSP 解一帧（ffmpeg/PyAV），ISAPI 抓图只能当"640×360 缩略图/低带宽保底"用。

### 7.4 其他

- **断流**：切 codec 时 RTSP 会断几秒，正在录的录像会分段落；录像库里会同时存在 H.265 老段和 H.264 新段，播放器要两种都支持。
- **时钟**：`timeMode=manual`，没有自动校时，长期会漂（当前秒级只是因为最近手动对过）。要稳就得切 NTP（改配置，本次未做）。附带影响：OSD 时间、录像检索时间、事件时间戳。
- **NTP 源**：`192.168.8.40` 现在不通（UDP/123 无应答），别直接把它写进相机；用 `ntp.aliyun.com` 或已配的 `hik-time.ys7.com`，并先按 §5 验证相机出网。
- **组播**：101/102 的 Multicast 是 `enabled=true` 但 dest 是 `0.0.0.0`，等于没启用；不要误以为在走组播。
- **403 端点**（本机型不支持，别再试）：`/ISAPI/System/network/DNS`、`/ISAPI/System/time/ntpTest`、`/ISAPI/System/Video/inputs/channels/1/snapshot`、`/ISAPI/Streaming/channels/101/snapshot`、`.../picture/capabilities`、`/ISAPI/System/Video/inputs/channels/1/capabilities`。

---

## 8. 产物清单（`rtsp_frames/cfg65_20261117/`）

| 文件 | 内容 |
|---|---|
| `ch101.xml` / `ch102.xml` | **设备原始配置（回滚包，务必保留）** |
| `ch101_caps.xml` / `ch102_caps.xml` | 可选编码/分辨率/码率范围 |
| `streaming_list.xml` | 通道总表（确认只有 101/102） |
| `time.xml` / `time_caps.xml` / `time_ntp.xml` / `time_ntp1.xml` | 时间与 NTP 原始 XML |
| `net_interfaces.xml` / `net_if1_ip.xml` | 网关 / DNS / 链路速率 |
| `device_info.xml` / `device_caps.xml` | 型号、固件、能力位（`isSupportNtp=true`） |
| `video_inputs.xml` / `audio_ch1.xml` | 视频输入（PAL）、音频通道 |
| `DRAFT_put_ch101_H264_min.xml` | **最小变更草案（2 行）** |
| `DRAFT_put_ch101_H264_rec.xml` | 推荐版草案（+码率 4096、关 SmartCodec/SVC） |
| `probe_result.json` | 逐条 GET 状态码/字节 |
| `live_verify.json` / `bitrate_5s.json` | ffprobe 实测 codec/分辨率/帧率、10 s 平均码率 |
| `ntp_probe.json` | NTP 候选实测结果 |
| `snap101_default.jpg` / `snap102_default.jpg` | 抓图实测（640×360） |

脚本（只读）：`scripts/isapi_cfg65_probe.py`、`scripts/isapi_cfg65_verify.py`、`scripts/rtsp_verify65.py`、`scripts/rtsp_bitrate65.py`、`scripts/ntp_probe65.py`（凭据均取环境变量，未硬编码）。

## 9. 本次未做 / 限制

- 未发任何 PUT/POST/DELETE，未改 codec、未改时间模式、未改 NTP、未改网络。
- 未能从相机侧直接测 NTP（无 shell、无 ISAPI ntpTest 端点），只做了平台侧实测和验证方案。
- 未能证明相机是否具备公网出口：本机在 1.x 网卡上无默认路由，无法代相机验证；需按 §5 的抓包/UI 测试确认。
- 抓图分辨率的"设备内部抓图设置"未定位到（本机型无对应 ISAPI 端点），只能记录现象。
