<script setup lang="ts">
import { ref } from 'vue'
import {
  MessageSquarePlus,
  MessageSquare,
  Trash2,
  Pencil,
  Check,
  X,
  Settings,
  RefreshCw,
} from 'lucide-vue-next'
import type { BackendHealth, ChatSession } from '../types/chat'
import petAvatar from '../assets/pet-avatar.jpg'

const props = defineProps<{
  sessions: ChatSession[]
  activeSessionId: string
  health: BackendHealth
}>()

const emit = defineEmits<{
  (e: 'create'): void
  (e: 'select', id: string): void
  (e: 'rename', id: string, title: string): void
  (e: 'delete', id: string): void
  (e: 'open-settings'): void
  (e: 'refresh-health'): void
}>()

const editingId = ref<string | null>(null)
const editingTitle = ref('')

function startEdit(session: ChatSession) {
  editingId.value = session.id
  editingTitle.value = session.title
}

function confirmEdit(id: string) {
  if (editingTitle.value.trim()) {
    emit('rename', id, editingTitle.value.trim())
  }
  editingId.value = null
}

function cancelEdit() {
  editingId.value = null
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar-brand">
      <img :src="petAvatar" alt="智能桌宠" class="brand-avatar" />
      <div class="brand-text">
        <h1>智能桌宠</h1>
        <span>Dify RAG · 飞书协同</span>
      </div>
    </div>

    <div class="sidebar-action">
      <button type="button" class="btn-new-chat" @click="emit('create')">
        <MessageSquarePlus :size="16" />
        <span>新建会话</span>
      </button>
    </div>

    <div class="session-section-label">会话列表 ({{ sessions.length }})</div>

    <div class="session-list">
      <div
        v-for="session in sessions"
        :key="session.id"
        class="session-item"
        :class="{ active: session.id === activeSessionId }"
        @click="emit('select', session.id)"
      >
        <MessageSquare :size="15" class="session-icon" />

        <div v-if="editingId === session.id" class="session-edit" @click.stop>
          <input
            v-model="editingTitle"
            type="text"
            class="session-edit-input"
            maxlength="40"
            @keyup.enter="confirmEdit(session.id)"
            @keyup.esc="cancelEdit"
          />
          <button type="button" class="icon-btn" title="保存" @click="confirmEdit(session.id)">
            <Check :size="14" />
          </button>
          <button type="button" class="icon-btn" title="取消" @click="cancelEdit">
            <X :size="14" />
          </button>
        </div>

        <template v-else>
          <div class="session-info">
            <div class="session-title" :title="session.title">{{ session.title }}</div>
            <div class="session-meta">
              <span>{{ session.messages.length }} 条消息</span>
              <span>·</span>
              <span>{{ formatTime(session.updatedAt) }}</span>
            </div>
          </div>

          <div class="session-actions" @click.stop>
            <button type="button" class="icon-btn" title="重命名" @click="startEdit(session)">
              <Pencil :size="13" />
            </button>
            <button
              type="button"
              class="icon-btn danger"
              title="删除会话"
              @click="emit('delete', session.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </template>
      </div>
    </div>

    <div class="sidebar-footer">
      <div class="health-card" :title="health.message">
        <span
          class="health-dot"
          :class="{
            ok: health.backendUp && health.difyReachable,
            warn: health.backendUp && !health.difyReachable,
            err: health.checked && !health.backendUp,
          }"
        ></span>
        <span class="health-label">
          <template v-if="!health.checked">检测连接中…</template>
          <template v-else-if="health.backendUp && health.difyReachable">后端与 Dify 正常</template>
          <template v-else-if="health.backendUp">后端在线 · Dify 未就绪</template>
          <template v-else>后端未连接</template>
        </span>
        <button type="button" class="icon-btn" title="重新检测" @click="emit('refresh-health')">
          <RefreshCw :size="13" />
        </button>
      </div>

      <button type="button" class="btn-settings" @click="emit('open-settings')">
        <Settings :size="15" />
        <span>基本设置</span>
      </button>
    </div>
  </aside>
</template>
