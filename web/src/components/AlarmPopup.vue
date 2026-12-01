<script setup lang="ts">
/**
 * 新告警弹窗：设置里开启「告警弹窗」后，新告警在右上角轮播。
 * - 单条：显示 2.5 秒
 * - 2 条及以上：最多同时显示 3 条，按 2.5 秒轮播下一批，带 +N 提示
 * 点击任意一条跳到 /alarms?focus=id
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, type AiResultItem, type AlarmItem } from '@/api'
import { useRobotStore } from '@/stores/robot'

type PopupItem = { alarm: AlarmItem; shot: AiResultItem | null }

const router = useRouter()
const robot = useRobotStore()
const enabled = ref(false)
const visible = ref<PopupItem[]>([])
const pending = ref<AlarmItem[]>([])
const total = ref(0)
let lastId = 0
let rotateTimer: ReturnType<typeof setTimeout> | undefined
let settingsTimer: ReturnType<typeof setInterval> | undefined

function clearAll() {
  if (rotateTimer) clearTimeout(rotateTimer)
  rotateTimer = undefined
  visible.value = []
  pending.value = []
  total.value = 0
}

async function loadSetting() {
  try {
    const res = await api.settings()
    enabled.value = res.values['alarm.popup_enabled'] === true
    if (!enabled.value) clearAll()
  } catch { /* 设置读不到就不弹 */ }
}

function rotate() {
  rotateTimer = undefined
  if (!pending.value.length) {
    clearAll()
    return
  }
  visible.value.shift()
  pump()
}

/** 最多同时 3 张；第 3 张之后进入 pending，2.5 秒轮播下一张 */
function pump() {
  while (visible.value.length < 3 && pending.value.length) {
    const a = pending.value.shift() as AlarmItem
    const item: PopupItem = { alarm: a, shot: null }
    visible.value.push(item)
    void api.aiResultByAlarm(a.id).then((r) => {
      const hit = visible.value.find((x) => x.alarm.id === a.id)
      if (hit) hit.shot = r
    }).catch(() => { /* 非 AI 告警没有证据图 */ })
  }
  if (visible.value.length && !rotateTimer) {
    rotateTimer = setTimeout(rotate, 2500)
  }
}

function show(a: AlarmItem) {
  if (!enabled.value) return
  pending.value.push(a)
  total.value += 1
  pump()
}

watch(() => robot.alarms, (list) => {
  if (!list?.length) return
  const max = Math.max(...list.map((a) => a.id))
  if (!lastId) { lastId = max; return }   // 首次加载不把历史告警弹一遍
  const fresh = list.filter((a) => a.id > lastId)
  lastId = max
  for (const a of fresh.sort((a, b) => a.id - b.id)) show(a)
}, { deep: true })

function openDetail(item: PopupItem) {
  const id = item.alarm.id
  clearAll()
  router.push({ name: 'alarms', query: { focus: String(id) } })
}

function timeText(s: string | null | undefined): string {
  return (s ?? '').replace('T', ' ').slice(5, 19)
}

function cameraText(it: PopupItem): string {
  if (it.shot?.camera_name) return it.shot.camera_name
  return it.alarm.message?.split(' ')[0] || '—'
}

function typeText(it: PopupItem): string {
  if (it.shot?.algorithm_name) return it.shot.algorithm_name
  return it.alarm.message?.replace(/^[^ ]+\s*检测到\s*/, '') || it.alarm.metric || '—'
}

onMounted(() => {
  void loadSetting()
  settingsTimer = setInterval(loadSetting, 30_000)
})
onBeforeUnmount(() => {
  clearAll()
  if (settingsTimer) clearInterval(settingsTimer)
})
</script>

<template>
  <div v-if="visible.length" class="alarm-stack">
    <div v-if="total > 1" class="alarm-stack-head">
      显示 {{ visible.length }} / {{ total }} 条
      <b v-if="pending.length">+{{ pending.length }}</b>
    </div>
    <TransitionGroup name="alarm-stack" tag="div" class="alarm-stack-list">
      <div v-for="it in visible" :key="it.alarm.id" class="alarm-pop"
           :class="it.alarm.level === 'critical' ? 'critical' : 'warn'"
           role="button" tabindex="0" title="点击查看告警详情"
           @click="openDetail(it)" @keydown.enter="openDetail(it)">
        <div class="ap-main">
          <div class="ap-time">{{ timeText(it.alarm.started_at) }}</div>
          <div class="ap-cam">{{ cameraText(it) }}</div>
          <div class="ap-type">{{ typeText(it) }}</div>
          <div class="ap-level">{{ it.alarm.level === 'critical' ? '严重' : '提醒' }}
            <span v-if="it.alarm.priority"> · {{ it.alarm.priority }}</span>
          </div>
        </div>
        <div class="ap-pic">
          <img v-if="it.shot?.image" :src="it.shot.image" alt="告警证据" />
          <span v-else class="ap-nopic">无图</span>
        </div>
        <i class="ap-progress" />
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.alarm-stack {
  position: fixed; right: 18px; top: 86px; z-index: 420;
  width: 322px; display: flex; flex-direction: column; gap: 6px;
  pointer-events: none;
}
.alarm-stack-list { position: relative; display: flex; flex-direction: column; gap: 6px; }
.alarm-stack-leave-active { position: absolute; left: 0; right: 0; }
.alarm-stack-head {
  align-self: flex-end; font-size: 10px; color: #ffd76a;
  background: rgba(4, 22, 44, .82); border: 1px solid rgba(255, 207, 63, .45);
  border-radius: 9px; padding: 2px 8px; pointer-events: auto;
}
.alarm-stack-head b { margin-left: 4px; color: #fff; }
.alarm-pop {
  position: relative; width: 100%; height: 112px;
  display: grid; grid-template-columns: minmax(0, 1fr) 42%;
  overflow: hidden; cursor: pointer; pointer-events: auto;
  background: rgba(4, 22, 44, 0.75);
  backdrop-filter: blur(7px);
  border: 1px solid rgba(255, 207, 63, 0.75);
  border-radius: 6px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4), 0 0 18px rgba(255, 190, 40, 0.18);
}
.alarm-pop.critical { border-color: rgba(255, 77, 79, 0.9); box-shadow: 0 10px 30px rgba(0,0,0,.45), 0 0 20px rgba(255,77,79,.28); }
.alarm-pop.warn { border-color: rgba(255, 207, 63, 0.85); }
.ap-main { padding: 8px 10px 7px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ap-time { font-size: 10px; color: #9fd2ff; font-variant-numeric: tabular-nums; }
.ap-cam { font-size: 12px; font-weight: 700; color: #eaf7ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ap-type { font-size: 11px; color: #cfe8ff; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ap-level { margin-top: auto; font-size: 10px; color: #ffd76a; }
.alarm-pop.critical .ap-level { color: #ff9a97; }
.ap-pic { position: relative; background: rgba(0, 12, 26, 0.55); display: grid; place-items: center; overflow: hidden; }
.ap-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ap-nopic { font-size: 10px; color: #7f9bb8; }
.ap-progress {
  position: absolute; left: 0; bottom: 0; height: 2px; width: 100%;
  background: linear-gradient(90deg, #ffd76a, #ff8a3c);
  transform-origin: left; animation: ap-progress 2.5s linear forwards;
}
.alarm-pop.critical .ap-progress { background: linear-gradient(90deg, #ff6b63, #ff2f2f); }
@keyframes ap-progress { from { transform: scaleX(1); } to { transform: scaleX(0); } }
.alarm-stack-enter-active { transition: opacity .28s ease, transform .28s ease; }
.alarm-stack-enter-from { opacity: 0; transform: translateX(28px); }
/* 退场不做 280ms 渐隐：卡片立即移除，DOM 严格 ≤3；剩余卡片用 move 平滑上移 */
.alarm-pop.alarm-stack-leave-active { position: absolute; left: 0; right: 0; }
.alarm-stack-move { transition: transform .24s ease; }
</style>
