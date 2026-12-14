import { onBeforeUnmount, onMounted, watch } from 'vue'
import { api } from '@/api'
import { useLockStore } from '@/stores/lock'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/composables/useToast'

/**
 * 空闲会话守卫：超过 N 分钟没有任何鼠标/键盘/滚动操作，就向服务端问一次"我还登录着吗"。
 * 服务端回 401 → 走全局拦截退回登录页（和"点着点着掉线"同一条路径）。
 *
 * N 从「系统设置 → 空闲多久自动退出（分钟）」读，默认 5 分钟；
 * 为什么不是定时心跳：每天几百次没人看的请求没意义；空闲才探一次，
 * 既不打扰在线用户，也不会让大屏挂一整晚假装还在跑。
 */
const FALLBACK_MINUTES = 5
const CHECK_EVERY_MS = 60_000
const REFRESH_SETTING_MS = 60_000

export function useIdleSessionGuard() {
  let lastActive = Date.now()
  let timer = 0
  let refreshTimer = 0

  const bump = () => { lastActive = Date.now() }
  const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel']
  const auth = useAuthStore()

  // 上次成功读到的设置：后端/代理短暂不可达时沿用，不能凭空退回“5 分钟必锁”，
  // 否则一断网就把人锁在门外（/auth/verify 也连不上，解不开）。
  const CACHE_KEY = 'jc_idle_cfg'
  function readCache(): { enabled: boolean; minutes: number } | null {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY)
      if (!raw) return null
      const o = JSON.parse(raw) as { enabled?: unknown; minutes?: unknown }
      const m = Number(o.minutes)
      return {
        enabled: o.enabled !== false,
        minutes: Number.isFinite(m) && m > 0 ? m : FALLBACK_MINUTES,
      }
    } catch { return null }
  }
  const cached = readCache()
  // 没有可信设置前默认不锁（锁了也解不开）；读到后再按服务端值执行。
  let enabled = cached ? cached.enabled : false
  let idleMinutes = cached ? cached.minutes : FALLBACK_MINUTES

  async function loadSetting(): Promise<boolean> {
    // 未登录不请求 /settings：首访 401 会触发全局拦截，把 /login 误标成 expired=1
    if (!auth.user) return false
    try {
      const res = await api.settings()
      const v = res.values as Record<string, unknown>
      // 只有明确 true 才启用；字段缺失/为 false 都不锁（避免旧缓存或后端缺字段把人锁住）
      enabled = v['security.idle_lock_enabled'] === true
      if (!enabled) {
        try { sessionStorage.removeItem(CACHE_KEY) } catch { /* 隐私模式忽略 */ }
      }
      const n = Number(v['security.idle_minutes'])
      idleMinutes = Number.isFinite(n) && n > 0 ? n : FALLBACK_MINUTES
      try {
        sessionStorage.setItem(CACHE_KEY, JSON.stringify({ enabled, minutes: idleMinutes }))
      } catch { /* 隐私模式忽略 */ }
      return true
    } catch {
      // 读不到：有缓存就用缓存；没有就保持“不锁”，等下次恢复再读
      return false
    }
  }

  async function check() {
    if (!enabled) return
    const idle = (Date.now() - lastActive) / 60000
    if (idle < idleMinutes) return
    lastActive = Date.now()

    // 锁屏前再确认一次服务端设置：旧标签页/旧缓存里 enabled 可能是 true，
    // 用户已经在设置页关掉定时锁屏时，不能因为缓存旧值继续锁人。
    const ok = await loadSetting()
    if (!ok || !enabled) return

    // 空闲超时 = 锁屏，不是退出登录。
    // 值班大屏半夜没人看，退出登录等于把现场画面关掉；锁屏既保护操作权限又能继续显示。
    const lock = useLockStore()
    lock.lock(Math.round(idleMinutes))
    toast(`已空闲 ${Math.round(idleMinutes)} 分钟，屏幕已锁定`, 'warn', 6000)
  }

  // 设置页保存后立刻生效，不用等下一次轮询
  const onSettingsSaved = () => { void loadSetting() }

  onMounted(() => {
    void loadSetting()
    refreshTimer = window.setInterval(() => { void loadSetting() }, REFRESH_SETTING_MS)
    // 登录成功后再读空闲设置（登录前读会 401）
    watch(() => auth.user, (u) => { if (u) void loadSetting() })
    window.addEventListener('jc:settings-updated', onSettingsSaved)
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    window.addEventListener('visibilitychange', bump)
    timer = window.setInterval(() => { void check() }, CHECK_EVERY_MS)
  })

  onBeforeUnmount(() => {
    events.forEach((e) => window.removeEventListener(e, bump))
    window.removeEventListener('visibilitychange', bump)
    window.removeEventListener('jc:settings-updated', onSettingsSaved)
    window.clearInterval(timer)
    window.clearInterval(refreshTimer)
  })
}
