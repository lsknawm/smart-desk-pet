<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Bell,
  Clock,
  Maximize2,
  MessageSquare,
  Send,
  SendHorizontal,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  CheckCheck,
  Plus,
} from 'lucide-vue-next'
import MessageItem from './MessageItem.vue'
import PetSprite from './PetSprite.vue'
import type { useChatStore } from '../composables/useChatStore'
import { usePetAssistant, type PetMood } from '../composables/usePetAssistant'
import petAvatar from '../assets/pet-avatar.jpg'

const props = defineProps<{
  store: ReturnType<typeof useChatStore>
  isElectron: boolean
}>()

const emit = defineEmits<{
  (e: 'open-studio'): void
  (e: 'open-settings'): void
}>()

const panelOpen = ref(true)
const activeTab = ref<'chat' | 'notify' | 'poses'>('chat')
const feishuQuickMode = ref(false)
const inputText = ref('')
const messagesEndRef = ref<HTMLElement | null>(null)
const nowTick = ref(Date.now())

// Reminder form
const reminderTitle = ref('')
const reminderMinutes = ref(5)
const reminderSendFeishu = ref(true)

// Draggable offset in web preview mode
const dragOffset = ref({ x: 0, y: 0 })

const pet = usePetAssistant(async (feishuPrompt) => {
  await props.store.sendMessage(feishuPrompt)
})

let clockTimer: number | null = null

const lastMessage = computed(() => {
  const list = props.store.activeSession.value.messages
  return list.length > 0 ? list[list.length - 1] : null
})

// Sync pet animation state automatically with live SSE streaming & Feishu replies!
watch(
  () => props.store.isStreaming.value,
  (streaming, wasStreaming) => {
    if (streaming) {
      pet.setMood('thinking')
      pet.showSpeech(feishuQuickMode.value ? '正在整理内容并推送到飞书群…' : '收到！我来翻翻知识库认真思考一下～', 'normal', 4000)
    } else if (wasStreaming && !streaming) {
      const msg = lastMessage.value
      if (msg && msg.role === 'assistant') {
        if (msg.error) {
          pet.pushNotification('对话异常', msg.error, 'info', { triggerPose: true, systemNotify: false })
        } else if (msg.content.includes('飞书消息发送成功')) {
          pet.pushNotification('飞书消息已送达', '已成功将消息推送至你的飞书测试群！', 'feishu', {
            triggerPose: true,
            systemNotify: true,
          })
        } else if (msg.content.trim()) {
          const plain = msg.content.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/[#*`>\n]+/g, ' ').trim()
          const summary = plain.length > 48 ? `${plain.slice(0, 48)}…` : plain
          pet.pushNotification('桌宠已回复', summary || '回复已生成完毕', 'reply', {
            triggerPose: !panelOpen.value,
            systemNotify: !panelOpen.value,
          })
          if (panelOpen.value) {
            pet.setMood('talking', 2200)
          }
        }
      }
    }
  }
)

watch(
  () => lastMessage.value?.content,
  (content) => {
    if (props.store.isStreaming.value && content && content.length > 10 && pet.mood.value === 'thinking') {
      pet.setMood('talking')
    }
    nextTick(() => {
      messagesEndRef.value?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    })
  }
)

watch(panelOpen, (open) => {
  window.electronAPI?.resizePet?.(open)
})

function handleDragMove(dx: number, dy: number) {
  if (props.isElectron && window.electronAPI?.moveBy) {
    window.electronAPI.moveBy(dx, dy)
    return
  }
  dragOffset.value = {
    x: Math.max(-680, Math.min(20, dragOffset.value.x + dx)),
    y: Math.max(-360, Math.min(20, dragOffset.value.y + dy)),
  }
}

function togglePanel() {
  panelOpen.value = !panelOpen.value
  if (panelOpen.value) {
    activeTab.value = 'chat'
  }
}

function openFeishuComposer() {
  panelOpen.value = true
  activeTab.value = 'chat'
  feishuQuickMode.value = true
  pet.setMood('talking', 2000)
  pet.showSpeech('已切到「发飞书模式」，直接输入要发给群里的内容就行啦！', 'normal', 4000)
}

function openRemindersTab() {
  panelOpen.value = true
  activeTab.value = 'notify'
  pet.markAllRead()
}

async function handleSend() {
  const raw = inputText.value.trim()
  if (!raw || props.store.isStreaming.value) return
  inputText.value = ''
  const hasFeishuPrefix = /(发送消息到飞书|发送到飞书|发送飞书|发飞书|通知飞书)/.test(raw)
  const finalQuery = feishuQuickMode.value && !hasFeishuPrefix ? `发送消息到飞书：${raw}` : raw
  await props.store.sendMessage(finalQuery)
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    handleSend()
  }
}

function createQuickReminder(seconds: number, defaultTitle: string) {
  const title = reminderTitle.value.trim() || defaultTitle
  pet.addReminder(title, seconds, reminderSendFeishu.value)
  reminderTitle.value = ''
}

function createCustomReminder() {
  const mins = Math.max(0.1, Number(reminderMinutes.value) || 5)
  const title = reminderTitle.value.trim() || '自定义桌面提醒'
  pet.addReminder(title, Math.round(mins * 60), reminderSendFeishu.value)
  reminderTitle.value = ''
}

function formatCountdown(triggerAt: number): string {
  const diff = Math.max(0, Math.ceil((triggerAt - nowTick.value) / 1000))
  const m = Math.floor(diff / 60)
  const s = diff % 60
  return m > 0 ? `${m}分${String(s).padStart(2, '0')}秒` : `${s}秒`
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const POSE_CARDS: { mood: PetMood; label: string; desc: string; speech: string }[] = [
  { mood: 'idle', label: '待机呼吸 + 自然眨眼', desc: '安静陪在桌面角落，定时眨眼呼吸', speech: '我在角落乖乖待机，随时叫我哦～' },
  { mood: 'thinking', label: '托腮思考检索', desc: '查 RAG 知识库与推理时自动切换', speech: '嗯…让我查一下知识库和上下文！' },
  { mood: 'talking', label: '元气招手回复', desc: 'SSE 流式输出回答时活泼挥手', speech: '主人看这里，答案整理好啦！' },
  { mood: 'notify', label: '举信封通知提醒', desc: '飞书送达、定时提醒或新消息触发', speech: '叮咚！有一封新的飞书/桌面通知请查收！' },
  { mood: 'happy', label: '摸头干饭彩蛋', desc: '点我摸头或投喂白米饭触发爱心', speech: '热腾腾的白米饭最棒啦！谢谢主人投喂 ♥' },
]

function previewPose(item: (typeof POSE_CARDS)[number]) {
  if (item.mood === 'happy') {
    pet.patPet()
    return
  }
  pet.setMood(item.mood, item.mood === 'idle' ? 0 : 4500)
  pet.showSpeech(item.speech, item.mood === 'notify' ? 'notify' : 'normal', 4500)
}

onMounted(() => {
  clockTimer = window.setInterval(() => {
    nowTick.value = Date.now()
  }, 1000)
  window.electronAPI?.resizePet?.(panelOpen.value)
})

onUnmounted(() => {
  if (clockTimer) window.clearInterval(clockTimer)
})
</script>

<template>
  <div class="floating-scene" :class="{ 'is-electron': isElectron }">
    <!-- 浏览器预览模式顶部轻量场景说明条（Electron 透明浮窗模式下自动隐藏） -->
    <div v-if="!isElectron" class="preview-desktop-bar">
      <div class="preview-bar-left">
        <img :src="petAvatar" alt="桌宠" class="preview-bar-icon" />
        <span class="preview-bar-title">智能桌宠 · 桌面悬浮小助理模式</span>
        <span class="preview-bar-hint">左键摸头/拖动 · 右键小人可切换「软萌 Q 版 / 全身立绘」或打开设置 · 浮窗支持对话、发飞书与定时通知</span>
      </div>
      <div class="preview-bar-actions">
        <button type="button" class="preview-pill-btn" @click="emit('open-settings')">
          <Settings :size="14" />
          <span>后端设置</span>
        </button>
        <button type="button" class="preview-pill-btn primary" @click="emit('open-studio')">
          <Maximize2 :size="14" />
          <span>切换完整工作台</span>
        </button>
      </div>
    </div>

    <!-- 浮窗主容器（右下角停靠，可自由拖动） -->
    <div
      class="floating-anchor"
      :style="!isElectron ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` } : undefined"
    >
      <!-- Codex 风格紧凑悬浮对话/通知面板 -->
      <transition name="panel-slide">
        <section v-if="panelOpen" class="codex-float-panel">
          <header class="float-panel-header">
            <div class="float-panel-brand">
              <span
                class="float-live-dot"
                :class="{ online: store.health.backendUp && store.health.difyReachable }"
              ></span>
              <span class="float-panel-title">桌面小助理</span>
              <span class="float-panel-tag">
                {{ store.health.backendUp && store.health.difyReachable ? 'Dify 在线' : '检查连接中' }}
              </span>
            </div>

            <div class="float-panel-tools">
              <button
                type="button"
                class="mini-icon-btn"
                :title="pet.soundEnabled.value ? '提示音已开（点击静音）' : '已静音（点击开启提示音）'"
                @click="pet.toggleSound()"
              >
                <Volume2 v-if="pet.soundEnabled.value" :size="14" />
                <VolumeX v-else :size="14" />
              </button>
              <button type="button" class="mini-icon-btn" title="后端设置" @click="emit('open-settings')">
                <Settings :size="14" />
              </button>
              <button type="button" class="mini-icon-btn" title="展开完整工作台" @click="emit('open-studio')">
                <Maximize2 :size="14" />
              </button>
              <button type="button" class="mini-icon-btn" title="收起浮窗只留桌宠" @click="panelOpen = false">
                <X :size="15" />
              </button>
            </div>
          </header>

          <!-- 面板 3 标签页 -->
          <nav class="float-tabs">
            <button
              type="button"
              class="float-tab"
              :class="{ active: activeTab === 'chat' }"
              @click="activeTab = 'chat'"
            >
              <MessageSquare :size="14" />
              <span>对话 / 飞书</span>
            </button>
            <button
              type="button"
              class="float-tab"
              :class="{ active: activeTab === 'notify' }"
              @click="openRemindersTab"
            >
              <Bell :size="14" />
              <span>通知提醒</span>
              <span v-if="pet.unreadCount.value > 0" class="tab-badge">{{ pet.unreadCount.value }}</span>
            </button>
            <button
              type="button"
              class="float-tab"
              :class="{ active: activeTab === 'poses' }"
              @click="activeTab = 'poses'"
            >
              <Sparkles :size="14" />
              <span>动作互动</span>
            </button>
          </nav>

          <!-- TAB 1：对话 & 快捷发飞书 -->
          <div v-if="activeTab === 'chat'" class="float-tab-body chat-tab">
            <div class="float-messages">
              <div v-if="store.activeSession.value.messages.length === 0" class="float-empty">
                <p class="float-empty-hello">{{ store.appInfo.openingStatement }}</p>
                <div class="float-quick-list">
                  <button
                    type="button"
                    class="float-quick-item"
                    @click="store.sendMessage('智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？')"
                  >
                    <Sparkles :size="13" />
                    <span>查知识库：实训代号与默认端口</span>
                  </button>
                  <button
                    type="button"
                    class="float-quick-item"
                    @click="openFeishuComposer"
                  >
                    <SendHorizontal :size="13" />
                    <span>切到「发飞书」模式给测试群发消息</span>
                  </button>
                </div>
              </div>

              <div v-else class="float-msg-list">
                <MessageItem
                  v-for="(msg, idx) in store.activeSession.value.messages"
                  :key="msg.id"
                  :message="msg"
                  :is-last="idx === store.activeSession.value.messages.length - 1"
                  :is-streaming="store.isStreaming.value"
                  @retry="store.retryLastMessage()"
                />
                <div ref="messagesEndRef"></div>
              </div>
            </div>

            <div class="float-composer">
              <div class="float-composer-bar">
                <button
                  type="button"
                  class="mode-chip"
                  :class="{ active: !feishuQuickMode }"
                  @click="feishuQuickMode = false"
                >
                  <MessageSquare :size="12" />
                  <span>问桌宠 / RAG</span>
                </button>
                <button
                  type="button"
                  class="mode-chip feishu"
                  :class="{ active: feishuQuickMode }"
                  @click="feishuQuickMode = true"
                >
                  <SendHorizontal :size="12" />
                  <span>直接发飞书群</span>
                </button>
                <button
                  v-if="store.activeSession.value.messages.length > 0"
                  type="button"
                  class="mode-chip subtle"
                  title="开启新对话"
                  @click="store.createNewSession()"
                >
                  <Plus :size="12" />
                  <span>新会话</span>
                </button>
              </div>

              <div class="float-input-row" :class="{ feishu: feishuQuickMode }">
                <textarea
                  v-model="inputText"
                  rows="2"
                  class="float-textarea"
                  :placeholder="
                    feishuQuickMode
                      ? '输入要推送到飞书测试群的正文，回车即发…'
                      : '随时问我知识库、代码问题，或切换发飞书…'
                  "
                  :disabled="store.isStreaming.value"
                  @keydown="handleKeydown"
                ></textarea>

                <button
                  v-if="store.isStreaming.value"
                  type="button"
                  class="float-send-btn stop"
                  title="停止生成"
                  @click="store.stopGeneration()"
                >
                  <Square :size="14" />
                </button>
                <button
                  v-else
                  type="button"
                  class="float-send-btn"
                  :class="{ feishu: feishuQuickMode }"
                  :disabled="!inputText.trim()"
                  title="发送"
                  @click="handleSend"
                >
                  <Send :size="14" />
                </button>
              </div>
            </div>
          </div>

          <!-- TAB 2：定时提醒与通知中心 -->
          <div v-else-if="activeTab === 'notify'" class="float-tab-body notify-tab">
            <div class="notify-card">
              <div class="notify-section-title">
                <Clock :size="14" />
                <span>创建桌面小助理提醒</span>
              </div>

              <input
                v-model="reminderTitle"
                type="text"
                class="notify-input"
                placeholder="提醒内容，例如：下午 3 点实训汇报 / 喝口水休息一下"
              />

              <label class="notify-check">
                <input v-model="reminderSendFeishu" type="checkbox" />
                <span>到点时顺便通过 Dify 推送一条飞书群提醒</span>
              </label>

              <div class="preset-row">
                <button
                  type="button"
                  class="preset-btn highlight"
                  @click="createQuickReminder(10, '10 秒演示提醒：桌面小助理通知生效啦！')"
                >
                  10 秒演示
                </button>
                <button
                  type="button"
                  class="preset-btn"
                  @click="createQuickReminder(300, '休息一下，喝口水活动肩颈')"
                >
                  5 分钟
                </button>
                <button
                  type="button"
                  class="preset-btn"
                  @click="createQuickReminder(1500, '25 分钟番茄专注完成！')"
                >
                  25 分钟
                </button>
                <div class="custom-min-wrap">
                  <input v-model.number="reminderMinutes" type="number" min="1" max="240" class="min-input" />
                  <span>分</span>
                  <button type="button" class="preset-btn primary" @click="createCustomReminder">设提醒</button>
                </div>
              </div>
            </div>

            <div v-if="pet.activeReminders.value.length > 0" class="notify-block">
              <div class="notify-block-head">
                <span>进行中的倒计时（{{ pet.activeReminders.value.length }}）</span>
              </div>
              <div v-for="r in pet.activeReminders.value" :key="r.id" class="reminder-row">
                <div class="reminder-info">
                  <div class="reminder-name">{{ r.title }}</div>
                  <div class="reminder-meta">
                    <span>剩余 {{ formatCountdown(r.triggerAt) }}</span>
                    <span v-if="r.sendFeishu" class="feishu-mini-tag">同步飞书</span>
                  </div>
                </div>
                <button type="button" class="mini-icon-btn" title="取消提醒" @click="pet.removeReminder(r.id)">
                  <Trash2 :size="13" />
                </button>
              </div>
            </div>

            <div class="notify-block">
              <div class="notify-block-head">
                <span>通知记录（{{ pet.notifications.value.length }}）</span>
                <div class="notify-head-actions">
                  <button type="button" class="text-link-btn" @click="pet.markAllRead()">
                    <CheckCheck :size="13" /> 全部已读
                  </button>
                  <button
                    v-if="pet.notifications.value.length > 0"
                    type="button"
                    class="text-link-btn danger"
                    @click="pet.clearNotifications()"
                  >
                    清空
                  </button>
                </div>
              </div>

              <div v-if="pet.notifications.value.length === 0" class="notify-empty">
                还没有通知记录～试试点上面的「10 秒演示」或给飞书发条消息吧！
              </div>

              <div v-else class="notif-list">
                <div v-for="n in pet.notifications.value" :key="n.id" class="notif-item" :class="n.kind">
                  <div class="notif-top">
                    <span class="notif-title">{{ n.title }}</span>
                    <span class="notif-time">{{ formatTime(n.createdAt) }}</span>
                  </div>
                  <div class="notif-body">{{ n.body }}</div>
                </div>
              </div>
            </div>
          </div>

          <!-- TAB 3：统一画风动作展示与互动 -->
          <div v-else class="float-tab-body poses-tab">
            <div class="skin-switch-bar">
              <button
                type="button"
                class="skin-switch-pill"
                :class="{ active: store.settings.petStyle === 'chibi' }"
                @click="store.setPetStyle('chibi')"
              >
                软萌 Q 版（动图）
              </button>
              <button
                type="button"
                class="skin-switch-pill"
                :class="{ active: store.settings.petStyle === 'standard' }"
                @click="store.setPetStyle('standard')"
              >
                精致全身立绘
              </button>
            </div>
            <p class="poses-intro">
              支持右键点击桌宠或在「设置」中随时切换「软萌 Q 版（多帧动图）」与「精致全身立绘」；对话、思考、发飞书与提醒时会自动切换动作，也可手动点下方预览：
            </p>
            <div class="pose-grid">
              <button
                v-for="item in POSE_CARDS"
                :key="item.mood"
                type="button"
                class="pose-card"
                :class="{ active: pet.mood.value === item.mood }"
                @click="previewPose(item)"
              >
                <div class="pose-name">{{ item.label }}</div>
                <div class="pose-desc">{{ item.desc }}</div>
              </button>
            </div>
          </div>
        </section>
      </transition>

      <!-- 桌宠小人本体（右键弹菜单可切换形象/打开设置） -->
      <PetSprite
        :mood="pet.mood.value"
        :pet-style="store.settings.petStyle"
        :is-blinking="pet.isBlinking.value"
        :bubble-text="pet.bubbleText.value"
        :bubble-kind="pet.bubbleKind.value"
        :show-bubble="pet.showBubble.value"
        :unread-count="pet.unreadCount.value"
        :heart-burst-id="pet.heartBurstId.value"
        :panel-open="panelOpen"
        :feishu-mode="feishuQuickMode"
        :backend-online="store.health.backendUp && store.health.difyReachable"
        @pat="pet.patPet()"
        @toggle-panel="togglePanel"
        @open-feishu="openFeishuComposer"
        @open-reminders="openRemindersTab"
        @open-settings="emit('open-settings')"
        @open-studio="emit('open-studio')"
        @change-style="store.setPetStyle($event)"
        @dismiss-bubble="pet.showBubble.value = false"
        @drag-move="handleDragMove"
      />
    </div>
  </div>
</template>
