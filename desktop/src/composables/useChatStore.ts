import { computed, reactive, ref, watch } from 'vue'
import type { AppInfo, AppSettings, BackendHealth, ChatMessage, ChatSession, PetStyle } from '../types/chat'
import { fetchAppInfo, fetchHealth, getDefaultBackendUrl, normalizeBaseUrl, stopChatTask, streamChat } from '../services/chatApi'

const SESSIONS_KEY = 'smart-desk-pet:sessions:v1'
const ACTIVE_ID_KEY = 'smart-desk-pet:active-session:v1'
const SETTINGS_KEY = 'smart-desk-pet:settings:v1'

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function loadSettings(): AppSettings {
  const defaultUrl = getDefaultBackendUrl()
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        backendUrl: parsed.backendUrl !== undefined ? normalizeBaseUrl(parsed.backendUrl) : defaultUrl,
        userId: parsed.userId || 'desk-pet-student',
        alwaysOnTop: Boolean(parsed.alwaysOnTop),
        petStyle: parsed.petStyle === 'standard' ? 'standard' : 'chibi',
      }
    }
  } catch {
    // fallback
  }
  return {
    backendUrl: defaultUrl,
    userId: 'desk-pet-student',
    alwaysOnTop: false,
    petStyle: 'chibi',
  }
}

function createEmptySession(title = '新对话'): ChatSession {
  const now = Date.now()
  return {
    id: createId('sess'),
    title,
    conversationId: '',
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((s) => ({
          ...s,
          messages: Array.isArray(s.messages)
            ? s.messages.map((m: ChatMessage) => ({ ...m, streaming: false }))
            : [],
        }))
      }
    }
  } catch {
    // fallback
  }
  return [createEmptySession()]
}

export function useChatStore() {
  const settings = reactive<AppSettings>(loadSettings())
  const sessions = ref<ChatSession[]>(loadSessions())

  const savedActiveId = localStorage.getItem(ACTIVE_ID_KEY)
  const activeSessionId = ref<string>(
    savedActiveId && sessions.value.some((s) => s.id === savedActiveId)
      ? savedActiveId
      : sessions.value[0].id
  )

  const health = reactive<BackendHealth>({
    checked: false,
    backendUp: false,
    difyConfigured: false,
    difyReachable: false,
    message: '正在检查后端状态…',
  })

  const appInfo = reactive<AppInfo>({
    openingStatement: '你好！我是你的智能桌宠助手，支持知识库检索问答、多轮连续对话和飞书群消息推送。',
    suggestedQuestions: [
      '智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？',
      '请用表格总结一下四天实训安排，并给出一段 Java WebClient 流式调用代码',
      '发送消息到飞书：桌宠桌面端 SSE 流式对话联调成功！',
    ],
    difyConfigured: false,
  })

  const isStreaming = ref(false)
  let activeController: AbortController | null = null
  let activeTaskId = ''

  const activeSession = computed<ChatSession>(() => {
    const found = sessions.value.find((s) => s.id === activeSessionId.value)
    return found || sessions.value[0]
  })

  watch(
    sessions,
    (val) => {
      try {
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(val))
      } catch {
        // ignore storage quota errors
      }
    },
    { deep: true }
  )

  watch(activeSessionId, (id) => {
    try {
      localStorage.setItem(ACTIVE_ID_KEY, id)
    } catch {
      // ignore
    }
  })

  watch(
    settings,
    (val) => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(val))
      } catch {
        // ignore
      }
    },
    { deep: true }
  )

  async function refreshConnection() {
    const [h, info] = await Promise.all([
      fetchHealth(settings.backendUrl),
      fetchAppInfo(settings.backendUrl),
    ])
    Object.assign(health, h)
    Object.assign(appInfo, info)
  }

  function createNewSession() {
    if (isStreaming.value) {
      stopGeneration()
    }
    const existingEmpty = sessions.value.find((s) => s.messages.length === 0)
    if (existingEmpty) {
      activeSessionId.value = existingEmpty.id
      return
    }
    const next = createEmptySession()
    sessions.value.unshift(next)
    activeSessionId.value = next.id
  }

  function selectSession(id: string) {
    if (id === activeSessionId.value) return
    if (isStreaming.value) {
      stopGeneration()
    }
    activeSessionId.value = id
  }

  function renameSession(id: string, title: string) {
    const trimmed = title.trim()
    if (!trimmed) return
    const target = sessions.value.find((s) => s.id === id)
    if (target) {
      target.title = trimmed
      target.updatedAt = Date.now()
    }
  }

  function deleteSession(id: string) {
    if (id === activeSessionId.value && isStreaming.value) {
      stopGeneration()
    }
    const idx = sessions.value.findIndex((s) => s.id === id)
    if (idx === -1) return
    sessions.value.splice(idx, 1)
    if (sessions.value.length === 0) {
      const fresh = createEmptySession()
      sessions.value.push(fresh)
      activeSessionId.value = fresh.id
    } else if (activeSessionId.value === id) {
      activeSessionId.value = sessions.value[Math.max(0, idx - 1)].id
    }
  }

  function clearActiveSession() {
    if (isStreaming.value) {
      stopGeneration()
    }
    const target = activeSession.value
    target.messages = []
    target.conversationId = ''
    target.title = '新对话'
    target.updatedAt = Date.now()
  }

  async function stopGeneration() {
    if (activeController) {
      activeController.abort()
      activeController = null
    }
    const taskId = activeTaskId
    activeTaskId = ''
    isStreaming.value = false

    const session = activeSession.value
    const last = session.messages[session.messages.length - 1]
    if (last && last.role === 'assistant' && last.streaming) {
      last.streaming = false
      last.stopped = true
      if (!last.content.trim()) {
        last.content = '（已停止生成）'
      }
    }
    if (taskId) {
      await stopChatTask(settings.backendUrl, taskId, settings.userId)
    }
  }

  async function sendMessage(rawText: string) {
    const query = rawText.trim()
    if (!query || isStreaming.value) return

    const session = activeSession.value
    const now = Date.now()

    if (session.messages.length === 0 && session.title === '新对话') {
      session.title = query.length > 18 ? `${query.slice(0, 18)}…` : query
    }

    const userMsg: ChatMessage = {
      id: createId('u'),
      role: 'user',
      content: query,
      createdAt: now,
    }
    const assistantMsg: ChatMessage = reactive({
      id: createId('a'),
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      streaming: true,
      steps: [],
    })

    session.messages.push(userMsg, assistantMsg)
    session.updatedAt = now

    isStreaming.value = true
    activeTaskId = ''
    const controller = new AbortController()
    activeController = controller

    await streamChat(
      settings.backendUrl,
      {
        query,
        conversationId: session.conversationId,
        user: settings.userId,
      },
      {
        onDelta(chunk, meta) {
          assistantMsg.content += chunk
          if (meta.conversationId) {
            session.conversationId = meta.conversationId
          }
          if (meta.taskId) {
            activeTaskId = meta.taskId
          }
          session.updatedAt = Date.now()
        },
        onStatus(node) {
          if (node.taskId) activeTaskId = node.taskId
          if (!assistantMsg.steps) assistantMsg.steps = []
          const existing = assistantMsg.steps.find((s) => s.title === node.title)
          if (existing) {
            existing.status = node.status
          } else {
            assistantMsg.steps.push({
              title: node.title,
              nodeType: node.nodeType,
              status: node.status,
            })
          }
        },
        onDone(meta) {
          if (meta.conversationId) {
            session.conversationId = meta.conversationId
          }
          if (meta.retrieverResources && meta.retrieverResources.length > 0) {
            assistantMsg.resources = meta.retrieverResources
          }
          assistantMsg.streaming = false
          session.updatedAt = Date.now()
        },
        onError(code, message) {
          assistantMsg.streaming = false
          assistantMsg.errorCode = code
          assistantMsg.error = message
          session.updatedAt = Date.now()
        },
      },
      controller.signal
    )

    if (activeController === controller) {
      activeController = null
    }
    activeTaskId = ''
    assistantMsg.streaming = false
    isStreaming.value = false
  }

  async function retryLastMessage() {
    if (isStreaming.value) return
    const session = activeSession.value
    if (session.messages.length < 2) return
    const last = session.messages[session.messages.length - 1]
    const prev = session.messages[session.messages.length - 2]
    if (last.role === 'assistant' && prev.role === 'user') {
      const prompt = prev.content
      session.messages.splice(session.messages.length - 2, 2)
      await sendMessage(prompt)
    }
  }

  function setPetStyle(style: PetStyle) {
    settings.petStyle = style
  }

  async function updateSettings(next: { backendUrl: string; userId: string; petStyle?: PetStyle }) {
    settings.backendUrl = normalizeBaseUrl(next.backendUrl)
    settings.userId = next.userId.trim() || 'desk-pet-student'
    if (next.petStyle) {
      settings.petStyle = next.petStyle
    }
    await refreshConnection()
  }

  async function toggleAlwaysOnTop() {
    const next = !settings.alwaysOnTop
    if (window.electronAPI?.setAlwaysOnTop) {
      settings.alwaysOnTop = await window.electronAPI.setAlwaysOnTop(next)
    } else {
      settings.alwaysOnTop = next
    }
  }

  return {
    settings,
    sessions,
    activeSessionId,
    activeSession,
    health,
    appInfo,
    isStreaming,
    refreshConnection,
    createNewSession,
    selectSession,
    renameSession,
    deleteSession,
    clearActiveSession,
    sendMessage,
    stopGeneration,
    retryLastMessage,
    setPetStyle,
    updateSettings,
    toggleAlwaysOnTop,
  }
}
