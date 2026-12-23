<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  MessageCircle,
  SendHorizontal,
  Bell,
  Maximize2,
  X,
  Settings,
  Check,
  Sparkles,
  Heart,
} from 'lucide-vue-next'
import type { PetMood } from '../composables/usePetAssistant'
import type { PetStyle } from '../types/chat'

import stdIdle from '../assets/pet/idle.png'
import stdBlink from '../assets/pet/blink.png'
import stdThinking from '../assets/pet/thinking.png'
import stdTalking from '../assets/pet/talking.png'
import stdNotify from '../assets/pet/notify.png'
import stdHappy from '../assets/pet/happy.png'

import chibiIdle from '../assets/pet-chibi/idle.webp'
import chibiThinking from '../assets/pet-chibi/thinking.webp'
import chibiTalking from '../assets/pet-chibi/talking.webp'
import chibiNotify from '../assets/pet-chibi/notify.webp'
import chibiHappy from '../assets/pet-chibi/happy.webp'

const STANDARD_SPRITES: Record<string, string> = {
  idle: stdIdle,
  blink: stdBlink,
  thinking: stdThinking,
  talking: stdTalking,
  notify: stdNotify,
  happy: stdHappy,
}

const CHIBI_SPRITES: Record<string, string> = {
  idle: chibiIdle,
  blink: chibiIdle, // animated webp already blinks natively
  thinking: chibiThinking,
  talking: chibiTalking,
  notify: chibiNotify,
  happy: chibiHappy,
}

const props = defineProps<{
  mood: PetMood
  petStyle: PetStyle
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
  (e: 'open-settings'): void
  (e: 'open-studio'): void
  (e: 'change-style', style: PetStyle): void
  (e: 'dismiss-bubble'): void
  (e: 'drag-move', dx: number, dy: number): void
}>()

const dragging = ref(false)
const showHearts = ref(false)
const contextMenu = ref<{ open: boolean; x: number; y: number }>({ open: false, x: 0, y: 0 })

let pointerDown = false
let movedEnough = false
let lastX = 0
let lastY = 0
let heartTimer: number | null = null

const activeSprite = computed(() => {
  if (props.petStyle === 'chibi') {
    return CHIBI_SPRITES[props.mood] || CHIBI_SPRITES.idle
  }
  if (props.mood === 'idle' && props.isBlinking) return STANDARD_SPRITES.blink
  return STANDARD_SPRITES[props.mood] || STANDARD_SPRITES.idle
})

const moodBadge = computed(() => {
  switch (props.mood) {
    case 'thinking':
      return props.petStyle === 'chibi' ? '放大镜调查中…' : '思考检索中…'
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

function openContextMenu(e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  const menuW = 218
  const menuH = 340
  const vw = window.innerWidth
  const vh = window.innerHeight
  const preferLeft = e.clientX + menuW + 12 > vw
  const rawX = preferLeft ? e.clientX - menuW : e.clientX
  const preferUp = e.clientY + menuH + 12 > vh
  const rawY = preferUp ? e.clientY - menuH - 6 : e.clientY
  const x = Math.max(12, Math.min(rawX, vw - menuW - 12))
  const y = Math.max(12, Math.min(rawY, vh - menuH - 12))
  contextMenu.value = { open: true, x, y }
}

function closeContextMenu() {
  if (contextMenu.value.open) {
    contextMenu.value.open = false
  }
}

function chooseStyle(style: PetStyle) {
  emit('change-style', style)
  closeContextMenu()
}

function runMenuAction(action: () => void) {
  closeContextMenu()
  action()
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  closeContextMenu()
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

function handleGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') closeContextMenu()
}

onMounted(() => {
  ;[...Object.values(STANDARD_SPRITES), ...Object.values(CHIBI_SPRITES)].forEach((src) => {
    const img = new Image()
    img.src = src
  })
  window.addEventListener('click', closeContextMenu)
  window.addEventListener('keydown', handleGlobalKeydown)
})

onUnmounted(() => {
  window.removeEventListener('click', closeContextMenu)
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div class="pet-stage" @contextmenu.prevent="openContextMenu">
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

    <!-- 角色本体区域（左键摸头/拖拽，右键弹菜单切换Q版或打开设置） -->
    <div
      class="pet-character-wrap"
      :class="[`mood-${mood}`, `style-${petStyle}`, { dragging }]"
      title="左键摸头/拖动 · 右键切换 Q 版或打开设置"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @contextmenu.prevent="openContextMenu"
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

      <!-- 透明立绘 / 动态 Q 版 WebP -->
      <img
        :src="activeSprite"
        alt="智能桌宠小助理"
        class="pet-sprite-img"
        :class="`style-${petStyle}`"
        draggable="false"
      />
    </div>

    <!-- 底部柔和投影 + 状态胶囊 -->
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
        title="设置（切换 Q 版 / 后端地址）"
        @click="emit('open-settings')"
      >
        <Settings :size="14" />
      </button>
    </div>

    <!-- 右键快捷上下文菜单 -->
    <Teleport to="body">
      <transition name="bubble-pop">
        <div
          v-if="contextMenu.open"
          class="pet-context-menu"
          :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
          @click.stop
          @contextmenu.prevent
        >
          <div class="ctx-section-title">切换桌宠形象</div>
          <button
            type="button"
            class="ctx-item"
            :class="{ selected: petStyle === 'chibi' }"
            @click="chooseStyle('chibi')"
          >
            <Sparkles :size="14" />
            <span>软萌 Q 版（动图）</span>
            <Check v-if="petStyle === 'chibi'" :size="14" class="ctx-check" />
          </button>
          <button
            type="button"
            class="ctx-item"
            :class="{ selected: petStyle === 'standard' }"
            @click="chooseStyle('standard')"
          >
            <Sparkles :size="14" />
            <span>精致全身立绘版</span>
            <Check v-if="petStyle === 'standard'" :size="14" class="ctx-check" />
          </button>

          <div class="ctx-divider"></div>

          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('open-settings'))">
            <Settings :size="14" />
            <span>打开设置…</span>
          </button>
          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('pat'))">
            <Heart :size="14" />
            <span>摸摸头 / 喂白米饭</span>
          </button>
          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('toggle-panel'))">
            <MessageCircle :size="14" />
            <span>{{ panelOpen ? '收起对话浮窗' : '展开对话浮窗' }}</span>
          </button>
          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('open-feishu'))">
            <SendHorizontal :size="14" />
            <span>快捷发飞书群消息</span>
          </button>
          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('open-reminders'))">
            <Bell :size="14" />
            <span>定时提醒与通知</span>
          </button>

          <div class="ctx-divider"></div>

          <button type="button" class="ctx-item" @click="runMenuAction(() => emit('open-studio'))">
            <Maximize2 :size="14" />
            <span>切换完整工作台</span>
          </button>
        </div>
      </transition>
    </Teleport>
  </div>
</template>
