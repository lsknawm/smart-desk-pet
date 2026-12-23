<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { MessageCircle, SendHorizontal, Bell, Maximize2, X } from 'lucide-vue-next'
import type { PetMood } from '../composables/usePetAssistant'

import idleImg from '../assets/pet/idle.png'
import blinkImg from '../assets/pet/blink.png'
import thinkingImg from '../assets/pet/thinking.png'
import talkingImg from '../assets/pet/talking.png'
import notifyImg from '../assets/pet/notify.png'
import happyImg from '../assets/pet/happy.png'

const SPRITES: Record<string, string> = {
  idle: idleImg,
  blink: blinkImg,
  thinking: thinkingImg,
  talking: talkingImg,
  notify: notifyImg,
  happy: happyImg,
}

const props = defineProps<{
  mood: PetMood
  isBlinking: boolean
  bubbleText: string
  bubbleKind: 'normal' | 'notify' | 'happy'
  showBubble: boolean
  unreadCount: number
  heartBurstId: number
  panelOpen: boolean
  feishuMode: boolean
  backendOnline: boolean
}>()

const emit = defineEmits<{
  (e: 'pat'): void
  (e: 'toggle-panel'): void
  (e: 'open-feishu'): void
  (e: 'open-reminders'): void
  (e: 'open-studio'): void
  (e: 'dismiss-bubble'): void
  (e: 'drag-move', dx: number, dy: number): void
}>()

const dragging = ref(false)
const showHearts = ref(false)
let pointerDown = false
let movedEnough = false
let lastX = 0
let lastY = 0
let heartTimer: number | null = null

const activeSprite = computed(() => {
  if (props.mood === 'idle' && props.isBlinking) return SPRITES.blink
  return SPRITES[props.mood] || SPRITES.idle
})

const moodBadge = computed(() => {
  switch (props.mood) {
    case 'thinking':
      return '思考检索中…'
    case 'talking':
      return '正在回复…'
    case 'notify':
      return '有新通知！'
    case 'happy':
      return '干饭开心 ♥'
    default:
      return props.backendOnline ? '在线待命中' : '离线待机'
  }
})

watch(
  () => props.heartBurstId,
  (val) => {
    if (!val) return
    showHearts.value = false
    requestAnimationFrame(() => {
      showHearts.value = true
    })
    if (heartTimer) window.clearTimeout(heartTimer)
    heartTimer = window.setTimeout(() => {
      showHearts.value = false
    }, 1100)
  }
)

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  pointerDown = true
  movedEnough = false
  lastX = e.screenX
  lastY = e.screenY
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!pointerDown) return
  const dx = e.screenX - lastX
  const dy = e.screenY - lastY
  if (!movedEnough && Math.hypot(dx, dy) > 5) {
    movedEnough = true
    dragging.value = true
  }
  if (movedEnough) {
    lastX = e.screenX
    lastY = e.screenY
    emit('drag-move', dx, dy)
  }
}

function onPointerUp() {
  if (!pointerDown) return
  const wasDrag = movedEnough
  pointerDown = false
  movedEnough = false
  dragging.value = false
  if (!wasDrag) {
    emit('pat')
  }
}

onMounted(() => {
  // Preload all 6 poses so blink & mood changes never flash
  Object.values(SPRITES).forEach((src) => {
    const img = new Image()
    img.src = src
  })
})
</script>

<template>
  <div class="pet-stage">
    <!-- 头顶浮窗消息气泡 -->
    <transition name="bubble-pop">
      <div
        v-if="showBubble && bubbleText"
        class="pet-speech-bubble"
        :class="bubbleKind"
        @click="emit('toggle-panel')"
      >
        <span class="pet-speech-text">{{ bubbleText }}</span>
        <button
          type="button"
          class="pet-speech-close"
          title="关闭气泡"
          @click.stop="emit('dismiss-bubble')"
        >
          <X :size="11" />
        </button>
      </div>
    </transition>

    <!-- 角色本体区域（点击摸头 / 拖拽移动） -->
    <div
      class="pet-character-wrap"
      :class="[`mood-${mood}`, { dragging }]"
      title="点我摸头互动 · 按住拖动位置"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <!-- 开心爱心粒子 -->
      <div v-if="showHearts" class="pet-particles" aria-hidden="true">
        <span class="particle p1">💙</span>
        <span class="particle p2">✨</span>
        <span class="particle p3">🍚</span>
        <span class="particle p4">♥</span>
      </div>

      <!-- 未读通知角标 -->
      <button
        v-if="unreadCount > 0"
        type="button"
        class="pet-unread-badge"
        title="查看未读通知"
        @pointerdown.stop
        @click.stop="emit('open-reminders')"
      >
        {{ unreadCount > 9 ? '9+' : unreadCount }}
      </button>

      <!-- 状态光晕 -->
      <div class="pet-glow" :class="`mood-${mood}`"></div>

      <!-- 透明立绘 -->
      <img
        :src="activeSprite"
        alt="智能桌宠小助理"
        class="pet-sprite-img"
        draggable="false"
      />
    </div>

    <!-- 底部柔和投影 + 快捷控制胶囊 -->
    <div class="pet-shadow"></div>

    <div class="pet-status-pill" :class="{ online: backendOnline }">
      <span class="pet-status-dot"></span>
      <span>{{ moodBadge }}</span>
    </div>

    <div class="pet-dock">
      <button
        type="button"
        class="pet-dock-btn"
        :class="{ active: panelOpen && !feishuMode }"
        title="打开对话浮窗"
        @click="emit('toggle-panel')"
      >
        <MessageCircle :size="15" />
        <span>对话</span>
      </button>
      <button
        type="button"
        class="pet-dock-btn"
        :class="{ active: panelOpen && feishuMode }"
        title="快捷发飞书群消息"
        @click="emit('open-feishu')"
      >
        <SendHorizontal :size="15" />
        <span>飞书</span>
      </button>
      <button
        type="button"
        class="pet-dock-btn"
        title="定时提醒与通知"
        @click="emit('open-reminders')"
      >
        <Bell :size="15" />
        <span v-if="unreadCount > 0" class="dock-dot"></span>
      </button>
      <button
        type="button"
        class="pet-dock-btn"
        title="展开完整多会话工作台"
        @click="emit('open-studio')"
      >
        <Maximize2 :size="14" />
      </button>
    </div>
  </div>
</template>
