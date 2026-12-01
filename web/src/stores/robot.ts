import { defineStore } from 'pinia'
import { api, type AlarmItem, type MapMeta, type StatusSnapshot } from '@/api'

const POLL_MS = 1000
const WS_RETRY_MS = 3000
const ALARM_EVERY = 2 // 每 2 次轮询刷一次告警（约 2s），弹窗要尽量接近实时

let ws: WebSocket | null = null

export const useRobotStore = defineStore('robot', {
  state: () => ({
    snapshot: null as StatusSnapshot | null,
    maps: [] as MapMeta[],
    currentMap: '' as string,
    alarms: [] as AlarmItem[],
    lastError: '' as string,
    deviceId: 1 as number,
    timer: 0 as number,
    ticks: 0 as number,
    wsConnected: false as boolean,
    wsPoseAt: 0 as number,
  }),
  getters: {
    online: (s) => s.snapshot?.online ?? false,
    /** 数据新鲜度：超过 3s 未更新，UI 必须标“数据过期”（方案 §10） */
    stale: (s) => (s.snapshot ? s.snapshot.age_s > 3 : true),
    battery: (s) => s.snapshot?.info?.battery ?? null,
    estop: (s) => s.snapshot?.info?.driver_port ?? null,
    robotState: (s) => s.snapshot?.status?.status ?? 'UNKNOWN',
    pose: (s) => s.snapshot?.pose ?? null,
  },
  actions: {
    /** 位姿 WebSocket：200ms 一帧，配合前端插值，机器人不再"瞬移" */
    startWs() {
      const dev = this.deviceId
      if (!dev) return                       // 当前场站没有设备：不连 WS
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      try {
        ws?.close()
      } catch { /* ignore */ }
      const sock = new WebSocket(`${proto}://${location.host}/api/v1/ws/robot/${dev}`)
      ws = sock
      sock.onopen = () => { this.wsConnected = true }
      sock.onclose = () => {
        this.wsConnected = false
        if (ws !== sock) return
        window.setTimeout(() => { if (this.deviceId === dev) this.startWs() }, WS_RETRY_MS)
      }
      sock.onerror = () => { this.wsConnected = false }
      sock.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data)
          // 切车瞬间旧连接可能还有一帧在路上：设备号不匹配就丢弃，别覆盖新车状态
          if (typeof m.robot_id === 'number' && m.robot_id !== this.deviceId) return
          if (m.type !== 'state' || !this.snapshot) return
          if (m.pose) this.snapshot.pose = m.pose
          if (m.status) this.snapshot.status = { ...(this.snapshot.status as object), ...m.status } as never
          if (m.online !== undefined) this.snapshot.online = m.online
          if (m.battery !== undefined && this.snapshot.info) this.snapshot.info.battery = m.battery
          this.wsPoseAt = Date.now()
        } catch { /* 忽略坏帧 */ }
      }
    },
    stopWs() {
      try { ws?.close() } catch { /* ignore */ }
      ws = null
      this.wsConnected = false
    },
    async refresh() {
      const dev = this.deviceId
      if (!dev) return                       // 没有设备就不轮询，避免 404 刷屏
      try {
        const snap = await api.status(dev)
        // 切车后旧请求可能才回来：别用它覆盖新车的状态
        if (dev !== this.deviceId) return
        this.snapshot = snap
        this.lastError = ''
      } catch (e) {
        if (dev !== this.deviceId) return
        this.lastError = e instanceof Error ? e.message : String(e)
      }
      if (++this.ticks % ALARM_EVERY === 0) await this.refreshAlarms()
    },
    setDevice(id: number) {
      if (this.deviceId === id) return
      // 切车 = 换数据源：旧 WS 必须断开，否则位姿一直推的是上一台车；
      // 地图/当前地图也要重拉，不然地图面板还停在旧车。
      this.stopWs()
      this.deviceId = id
      this.snapshot = null
      this.maps = []
      this.currentMap = ''
      void this.refresh()
      void this.loadMaps().catch(() => { /* 地图失败不阻塞状态 */ })
      this.startWs()
    },
    /**
     * 当前场站没有设备：停 WS、清快照，别让首页继续显示上一站的机器人。
     * 之后切到有设备的场站时再走 setDevice，会重新拉状态和地图。
     */
    clearDevice() {
      this.stopWs()
      this.deviceId = 0
      this.snapshot = null
      this.maps = []
      this.currentMap = ''
      this.lastError = ''
    },
    async refreshAlarms() {
      try {
        this.alarms = (await api.alarms()).items
      } catch {
        /* 告警拉取失败不打断状态轮询 */
      }
    },
    async ackAlarm(id: number) {
      const acked = await api.ackAlarm(id)
      const hit = this.alarms.find((a) => a.id === id)
      if (hit) Object.assign(hit, acked)
    },
    async loadMaps() {
      // 必须带 deviceId：api.maps()/api.currentMap() 默认都是 1，切车后就会拿到 1 号车的地图
      const dev = this.deviceId
      if (!dev) {
        this.maps = []
        this.currentMap = ''
        return
      }
      const maps = await api.maps(dev)
      const current = await api.currentMap(dev)
      if (dev !== this.deviceId) return   // 旧车的图晚到，丢弃
      this.maps = maps
      this.currentMap = current.name
    },
    start() {
      if (this.timer) return
      void this.refresh()
      this.timer = window.setInterval(() => void this.refresh(), POLL_MS)
    },
    stop() {
      if (this.timer) {
        window.clearInterval(this.timer)
        this.timer = 0
      }
    },
  },
})
