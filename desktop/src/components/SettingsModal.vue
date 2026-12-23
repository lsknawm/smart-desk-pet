<script setup lang="ts">
import { ref, watch } from 'vue'
import { CheckCircle2, XCircle, Loader2, X, Server } from 'lucide-vue-next'
import type { AppSettings, BackendHealth } from '../types/chat'
import { fetchHealth } from '../services/chatApi'

const props = defineProps<{
  open: boolean
  settings: AppSettings
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', payload: { backendUrl: string; userId: string }): void
}>()

const backendUrl = ref(props.settings.backendUrl)
const userId = ref(props.settings.userId)
const testing = ref(false)
const testResult = ref<BackendHealth | null>(null)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      backendUrl.value = props.settings.backendUrl
      userId.value = props.settings.userId
      testResult.value = null
    }
  }
)

async function handleTest() {
  testing.value = true
  testResult.value = null
  testResult.value = await fetchHealth(backendUrl.value)
  testing.value = false
}

function handleSave() {
  emit('save', {
    backendUrl: backendUrl.value,
    userId: userId.value,
  })
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-backdrop" @click.self="emit('close')">
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">
            <Server :size="18" />
            <h2>基本设置</h2>
          </div>
          <button type="button" class="icon-btn" @click="emit('close')">
            <X :size="18" />
          </button>
        </div>

        <div class="modal-body">
          <div class="form-group">
            <label for="backend-url">Spring Boot 后端服务地址</label>
            <input
              id="backend-url"
              v-model="backendUrl"
              type="text"
              placeholder="留空走同源代理，或填 http://localhost:8080"
            />
            <p class="form-hint">
              浏览器预览留空会自动代理至本机 <code>http://localhost:8080</code>；Electron 桌面端默认直连 <code>http://localhost:8080</code>，也可填云服务器地址（如 <code>http://你的IP:8080</code>）。
            </p>
          </div>

          <div class="form-group">
            <label for="user-id">用户标识（user）</label>
            <input
              id="user-id"
              v-model="userId"
              type="text"
              placeholder="desk-pet-student"
            />
            <p class="form-hint">用于 Dify 区分不同用户会话历史与记忆。</p>
          </div>

          <div class="test-row">
            <button type="button" class="btn-secondary" :disabled="testing" @click="handleTest">
              <Loader2 v-if="testing" :size="14" class="spin" />
              <span>{{ testing ? '测试中…' : '测试后端与 Dify 连接' }}</span>
            </button>
          </div>

          <div
            v-if="testResult"
            class="test-banner"
            :class="testResult.backendUp && testResult.difyReachable ? 'ok' : 'err'"
          >
            <CheckCircle2 v-if="testResult.backendUp && testResult.difyReachable" :size="16" />
            <XCircle v-else :size="16" />
            <div>
              <div class="test-banner-msg">{{ testResult.message }}</div>
              <div v-if="testResult.difyBaseUrl" class="test-banner-sub">
                后端当前对接 Dify 地址：{{ testResult.difyBaseUrl }}
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-ghost" @click="emit('close')">取消</button>
          <button type="button" class="btn-primary" @click="handleSave">保存设置</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
