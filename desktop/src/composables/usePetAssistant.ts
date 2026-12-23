import { computed, onMounted, onUnmounted, ref } from 'vue'

export type PetMood = 'idle' | 'thinking' | 'talking' | 'notify' | 'happy'

export interface PetNotification {
  id: string
  title: string
  body: string
  kind: 'info' | 'feishu' | 'reminder' | 'reply'
  createdAt: number
  read: boolean
}

export interface PetReminder {
  id: string
  title: string
  triggerAt: number
  sendFeishu: boolean
  triggered: boolean
}

const REMINDERS_KEY = 'smart-desk-pet:reminders:v1'
const NOTIFS_KEY = 'smart-desk-pet:notifs:v1'
const SOUND_KEY = 'smart-desk-pet:sound:v1'

const PAT_LINES = [
  '诶嘿～主人摸摸头，算力瞬间 +100%！',
  '比起复杂的深度推理，先来一碗香喷喷的白米饭吧 🍚',
  '才、才不是特意为了等你呢，只是在待机省电啦～',
  '有消息要发飞书吗？点下面「发飞书」我秒速帮你送达！',
  '主人辛苦啦！记得喝口水、活动一下肩膀哦 💙',
]

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export function usePetAssistant(onTriggerFeishuReminder?: (text: string) => Promise<void>) {
  const mood = ref<PetMood>('idle')
  const isBlinking = ref(false)
  const bubbleText = ref('主人你好呀～我是桌面小助理「大肥鱼」，点我可以摸头，点聊天就能对话或发飞书哦！')
  const bubbleKind = ref<'normal' | 'notify' | 'happy'>('normal')
  const showBubble = ref(true)
  const soundEnabled = ref(localStorage.getItem(SOUND_KEY) !== 'false')
  const heartBurstId = ref(0)

  const notifications = ref<PetNotification[]>(loadJson(NOTIFS_KEY, []))
  const reminders = ref<PetReminder[]>(loadJson(REMINDERS_KEY, []))

  const unreadCount = computed(() => notifications.value.filter((n) => !n.read).length)
  const activeReminders = computed(() => reminders.value.filter((r) => !r.triggered))

  let moodResetTimer: number | null = null
  let bubbleTimer: number | null = null
  let blinkScheduleTimer: number | null = null
  let blinkEndTimer: number | null = null
  let reminderInterval: number | null = null
  let patIdx = 0

  function loadJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key)
      return raw ? JSON.parse(raw) : fallback
    } catch {
      return fallback
    }
  }

  function saveState() {
    try {
      localStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders.value.slice(0, 30)))
      localStorage.setItem(NOTIFS_KEY, JSON.stringify(notifications.value.slice(0, 40)))
      localStorage.setItem(SOUND_KEY, String(soundEnabled.value))
    } catch {
      // ignore
    }
  }

  function playChime(type: 'soft' | 'notify' = 'notify') {
    if (!soundEnabled.value) return
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const now = ctx.currentTime
      const notes = type === 'notify' ? [659.25, 880.0] : [523.25, 659.25]
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + i * 0.11)
        gain.gain.setValueAtTime(0.001, now + i * 0.11)
        gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.22)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + i * 0.11)
        osc.stop(now + i * 0.11 + 0.24)
      })
    } catch {
      // ignore browser autoplay restriction
    }
  }

  async function sendDesktopNotification(title: string, body: string) {
    if (window.electronAPI?.notify) {
      await window.electronAPI.notify(title, body)
      return
    }
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        new Notification(title, { body })
      } else if (Notification.permission === 'default') {
        try {
          const perm = await Notification.requestPermission()
          if (perm === 'granted') new Notification(title, { body })
        } catch {
          // ignore
        }
      }
    }
  }

  function showSpeech(text: string, kind: 'normal' | 'notify' | 'happy' = 'normal', durationMs = 6000) {
    bubbleText.value = text
    bubbleKind.value = kind
    showBubble.value = true
    if (bubbleTimer) window.clearTimeout(bubbleTimer)
    if (durationMs > 0) {
      bubbleTimer = window.setTimeout(() => {
        showBubble.value = false
      }, durationMs)
    }
  }

  function setMood(next: PetMood, revertAfterMs = 0) {
    if (moodResetTimer) {
      window.clearTimeout(moodResetTimer)
      moodResetTimer = null
    }
    mood.value = next
    if (next !== 'idle') {
      isBlinking.value = false
    }
    if (revertAfterMs > 0) {
      moodResetTimer = window.setTimeout(() => {
        mood.value = 'idle'
      }, revertAfterMs)
    }
  }

  function pushNotification(
    title: string,
    body: string,
    kind: PetNotification['kind'] = 'info',
    options?: { triggerPose?: boolean; systemNotify?: boolean }
  ) {
    const item: PetNotification = {
      id: uid('notif'),
      title,
      body,
      kind,
      createdAt: Date.now(),
      read: false,
    }
    notifications.value.unshift(item)
    saveState()

    if (options?.triggerPose !== false) {
      setMood('notify', 5500)
      showSpeech(`【${title}】${body}`, 'notify', 8000)
      playChime('notify')
    }
    if (options?.systemNotify) {
      sendDesktopNotification(title, body)
    }
  }

  function patPet() {
    const line = PAT_LINES[patIdx % PAT_LINES.length]
    patIdx += 1
    heartBurstId.value += 1
    setMood('happy', 3800)
    showSpeech(line, 'happy', 4500)
    playChime('soft')
  }

  function addReminder(title: string, delaySeconds: number, sendFeishu: boolean) {
    const clean = title.trim() || '休息一下，记得喝水哦'
    const seconds = Math.max(5, Math.round(delaySeconds))
    const item: PetReminder = {
      id: uid('rem'),
      title: clean,
      triggerAt: Date.now() + seconds * 1000,
      sendFeishu,
      triggered: false,
    }
    reminders.value.unshift(item)
    saveState()
    const timeDesc = seconds < 60 ? `${seconds} 秒` : `${Math.round(seconds / 60)} 分钟`
    setMood('talking', 2800)
    showSpeech(`好哒！${timeDesc}后我会准时提醒你「${clean}」${sendFeishu ? '（并同步推送飞书群）' : ''}～`, 'normal', 5000)
  }

  function removeReminder(id: string) {
    reminders.value = reminders.value.filter((r) => r.id !== id)
    saveState()
  }

  function markAllRead() {
    notifications.value.forEach((n) => {
      n.read = true
    })
    saveState()
  }

  function clearNotifications() {
    notifications.value = []
    saveState()
  }

  function toggleSound() {
    soundEnabled.value = !soundEnabled.value
    saveState()
  }

  function scheduleNextBlink() {
    const delay = 2800 + Math.random() * 2800
    blinkScheduleTimer = window.setTimeout(() => {
      if (mood.value === 'idle') {
        isBlinking.value = true
        blinkEndTimer = window.setTimeout(() => {
          isBlinking.value = false
          scheduleNextBlink()
        }, 150)
      } else {
        scheduleNextBlink()
      }
    }, delay)
  }

  function tickReminders() {
    const now = Date.now()
    let changed = false
    for (const r of reminders.value) {
      if (!r.triggered && r.triggerAt <= now) {
        r.triggered = true
        changed = true
        pushNotification('定时提醒到了', r.title, 'reminder', {
          triggerPose: true,
          systemNotify: true,
        })
        if (r.sendFeishu && onTriggerFeishuReminder) {
          onTriggerFeishuReminder(`发送消息到飞书：【智能桌宠定时提醒】${r.title}`)
        }
      }
    }
    if (changed) saveState()
  }

  onMounted(() => {
    scheduleNextBlink()
    reminderInterval = window.setInterval(tickReminders, 1000)
    bubbleTimer = window.setTimeout(() => {
      showBubble.value = false
    }, 6500)
  })

  onUnmounted(() => {
    if (moodResetTimer) window.clearTimeout(moodResetTimer)
    if (bubbleTimer) window.clearTimeout(bubbleTimer)
    if (blinkScheduleTimer) window.clearTimeout(blinkScheduleTimer)
    if (blinkEndTimer) window.clearTimeout(blinkEndTimer)
    if (reminderInterval) window.clearInterval(reminderInterval)
  })

  return {
    mood,
    isBlinking,
    bubbleText,
    bubbleKind,
    showBubble,
    soundEnabled,
    heartBurstId,
    notifications,
    reminders,
    unreadCount,
    activeReminders,
    setMood,
    showSpeech,
    pushNotification,
    patPet,
    addReminder,
    removeReminder,
    markAllRead,
    clearNotifications,
    toggleSound,
  }
}
