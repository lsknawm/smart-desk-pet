<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import {
  Send,
  Square,
  Trash2,
  Pin,
  PinOff,
  Sparkles,
  SendHorizontal,
  Settings,
  PanelBottomOpen,
} from 'lucide-vue-next'
import Sidebar from './components/Sidebar.vue'
import MessageItem from './components/MessageItem.vue'
import SettingsModal from './components/SettingsModal.vue'
import FloatingAssistant from './components/FloatingAssistant.vue'
import { useChatStore } from './composables/useChatStore'
import petAvatar from './assets/pet-avatar.jpg'

const store = useChatStore()
const inputText = ref('')
const showSettings = ref(false)
const messagesEndRef = ref<HTMLElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const isElectron = Boolean(window.electronAPI?.isElectron)

function resolveInitialMode(): 'pet' | 'studio' {
  if (typeof window !== 'undefined' && window.location.hash.includes('mode=studio')) {
    return 'studio'
  }
  return 'pet'
}

const viewMode = ref<'pet' | 'studio'>(resolveInitialMode())

watch(
  viewMode,
  (mode) => {
    if (isElectron && mode === 'pet') {
      document.documentElement.classList.add('transparent-pet-window')
    } else {
      document.documentElement.classList.remove('transparent-pet-window')
    }
  },
  { immediate: true }
)

async function switchMode(target: 'pet' | 'studio') {
  if (isElectron && window.electronAPI?.setMode) {
    await window.electronAPI.setMode(target)
    return
  }
  viewMode.value = target
  window.location.hash = target === 'pet' ? 'mode=pet' : 'mode=studio'
}

function scrollToBottom() {
  nextTick(() => {
    messagesEndRef.value?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  })
}

watch(
  () => [
    store.activeSession.value.id,
    store.activeSession.value.messages.length,
    store.activeSession.value.messages[store.activeSession.value.messages.length - 1]?.content,
  ],
  () => {
    if (viewMode.value === 'studio') {
      scrollToBottom()
    }
  }
)

function autoResize() {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
}

async function handleSend() {
  const text = inputText.value.trim()
  if (!text || store.isStreaming.value) return
  inputText.value = ''
  nextTick(autoResize)
  await store.sendMessage(text)
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    handleSend()
  }
}

function fillQuickPrompt(prompt: string, autoSend = true) {
  if (autoSend) {
    store.sendMessage(prompt)
  } else {
    inputText.value = prompt
    nextTick(() => {
      autoResize()
      textareaRef.value?.focus()
    })
  }
}

onMounted(() => {
  store.refreshConnection()
})
</script>

<template>
  <!-- 桌面浮窗小助理模式 -->
  <FloatingAssistant
    v-if="viewMode === 'pet'"
    :store="store"
    :is-electron="isElectron"
    @open-studio="switchMode('studio')"
    @open-settings="showSettings = true"
  />

  <!-- 完整多会话工作台模式 -->
  <div v-else class="app-shell">
    <Sidebar
      :sessions="store.sessions.value"
      :active-session-id="store.activeSessionId.value"
      :health="store.health"
      @create="store.createNewSession()"
      @select="store.selectSession($event)"
      @rename="(id, title) => store.renameSession(id, title)"
      @delete="store.deleteSession($event)"
      @open-settings="showSettings = true"
      @refresh-health="store.refreshConnection()"
    />

    <main class="chat-main">
      <header class="chat-header">
        <div class="chat-header-left">
          <h2 class="chat-title">{{ store.activeSession.value.title }}</h2>
          <span
            v-if="store.activeSession.value.conversationId"
            class="context-badge active"
            :title="`Dify 会话 ID: ${store.activeSession.value.conversationId}`"
          >
            多轮上下文已绑定
          </span>
          <span v-else class="context-badge">新会话</span>
        </div>

        <div class="chat-header-actions">
          <button
            type="button"
            class="header-btn active"
            title="切换为透明桌面浮窗小助理"
            @click="switchMode('pet')"
          >
            <PanelBottomOpen :size="15" />
            <span>桌面浮窗小助理</span>
          </button>

          <button
            v-if="isElectron"
            type="button"
            class="header-btn"
            :class="{ active: store.settings.alwaysOnTop }"
            title="窗口置顶"
            @click="store.toggleAlwaysOnTop()"
          >
            <PinOff v-if="store.settings.alwaysOnTop" :size="15" />
            <Pin v-else :size="15" />
            <span>{{ store.settings.alwaysOnTop ? '取消置顶' : '窗口置顶' }}</span>
          </button>

          <button
            type="button"
            class="header-btn"
            title="清空当前会话消息"
            :disabled="store.activeSession.value.messages.length === 0"
            @click="store.clearActiveSession()"
          >
            <Trash2 :size="15" />
            <span>清空对话</span>
          </button>

          <button type="button" class="header-btn" title="配置后端地址" @click="showSettings = true">
            <Settings :size="15" />
            <span>{{ store.settings.backendUrl ? store.settings.backendUrl.replace(/^https?:\/\//, '') : '本机后端 (8080)' }}</span>
          </button>
        </div>
      </header>

      <section class="chat-messages">
        <div v-if="store.activeSession.value.messages.length === 0" class="welcome-panel">
          <img :src="petAvatar" alt="智能桌宠" class="welcome-avatar" />
          <h3>你好，我是智能桌宠助手</h3>
          <p class="welcome-desc">{{ store.appInfo.openingStatement }}</p>

          <div class="quick-grid">
            <button
              v-for="q in store.appInfo.suggestedQuestions"
              :key="q"
              type="button"
              class="quick-card"
              @click="fillQuickPrompt(q, true)"
            >
              <Sparkles :size="15" class="quick-icon" />
              <span>{{ q }}</span>
            </button>
          </div>
        </div>

        <div v-else class="messages-container">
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
      </section>

      <footer class="composer-wrap">
        <div class="composer-shortcuts">
          <button
            type="button"
            class="shortcut-chip"
            :disabled="store.isStreaming.value"
            @click="fillQuickPrompt('发送消息到飞书：', false)"
          >
            <SendHorizontal :size="13" />
            <span>发飞书指令模板</span>
          </button>
          <button
            type="button"
            class="shortcut-chip"
            :disabled="store.isStreaming.value"
            @click="fillQuickPrompt('智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？', true)"
          >
            <Sparkles :size="13" />
            <span>测试 RAG 知识库</span>
          </button>
        </div>

        <div class="composer-box">
          <textarea
            ref="textareaRef"
            v-model="inputText"
            rows="1"
            class="composer-input"
            placeholder="输入问题，或输入「发送消息到飞书：内容」触发群推送（Enter 发送，Shift+Enter 换行）"
            :disabled="store.isStreaming.value"
            @input="autoResize"
            @keydown="handleKeydown"
          ></textarea>

          <button
            v-if="store.isStreaming.value"
            type="button"
            class="btn-stop"
            title="停止生成"
            @click="store.stopGeneration()"
          >
            <Square :size="15" />
            <span>停止生成</span>
          </button>

          <button
            v-else
            type="button"
            class="btn-send"
            :disabled="!inputText.trim()"
            title="发送"
            @click="handleSend"
          >
            <Send :size="15" />
            <span>发送</span>
          </button>
        </div>
      </footer>
    </main>
  </div>

  <SettingsModal
    :open="showSettings"
    :settings="store.settings"
    @close="showSettings = false"
    @save="store.updateSettings($event)"
  />
</template>
