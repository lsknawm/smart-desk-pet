<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertCircle, BookOpen, Brain, CheckCircle2, ChevronDown, ChevronRight, Loader2, RotateCcw, User } from 'lucide-vue-next'
import type { ChatMessage } from '../types/chat'
import { renderMarkdown, splitReasoning } from '../utils/markdown'
import petAvatar from '../assets/pet-avatar.jpg'

const props = defineProps<{
  message: ChatMessage
  isLast: boolean
  isStreaming: boolean
}>()

const emit = defineEmits<{
  (e: 'retry'): void
}>()

const showResources = ref(false)
const showThinking = ref(false)

const parsed = computed(() => splitReasoning(props.message.content))
const renderedHtml = computed(() => renderMarkdown(parsed.value.answer))

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function handleContentClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  const btn = target?.closest('.code-copy-btn') as HTMLButtonElement | null
  if (!btn) return
  const encoded = btn.getAttribute('data-copy-code')
  if (!encoded) return
  try {
    await navigator.clipboard.writeText(decodeURIComponent(encoded))
    const prev = btn.textContent
    btn.textContent = '已复制'
    btn.classList.add('copied')
    setTimeout(() => {
      btn.textContent = prev || '复制代码'
      btn.classList.remove('copied')
    }, 1500)
  } catch {
    btn.textContent = '复制失败'
  }
}
</script>

<template>
  <div class="msg-row" :class="message.role">
    <div class="msg-avatar">
      <img v-if="message.role === 'assistant'" :src="petAvatar" alt="智能桌宠" />
      <div v-else class="user-avatar">
        <User :size="16" />
      </div>
    </div>

    <div class="msg-body">
      <div class="msg-header">
        <span class="msg-sender">{{ message.role === 'assistant' ? '智能桌宠' : '我' }}</span>
        <span class="msg-time">{{ formatTime(message.createdAt) }}</span>
      </div>

      <!-- 工作流节点状态条 -->
      <div v-if="message.role === 'assistant' && message.steps && message.steps.length > 0" class="node-steps">
        <span
          v-for="step in message.steps"
          :key="step.title"
          class="node-pill"
          :class="step.status"
        >
          <Loader2 v-if="step.status === 'started'" :size="12" class="spin" />
          <CheckCircle2 v-else :size="12" />
          <span>{{ step.title }}</span>
        </span>
      </div>

      <!-- 用户消息 -->
      <div v-if="message.role === 'user'" class="bubble user-bubble">
        {{ message.content }}
      </div>

      <!-- 助手消息 -->
      <div v-else class="bubble assistant-bubble">
        <div
          v-if="message.streaming && !parsed.answer && !parsed.thinking && !message.error"
          class="thinking-indicator"
        >
          <Loader2 :size="15" class="spin" />
          <span>桌宠正在思考并检索中…</span>
        </div>

        <!-- 模型思考过程折叠块 -->
        <div v-if="parsed.thinking" class="think-box">
          <button type="button" class="think-toggle" @click="showThinking = !showThinking">
            <Brain :size="13" />
            <span>{{ parsed.thinkingDone ? '已深度思考' : '正在深度思考…' }}</span>
            <ChevronDown v-if="showThinking" :size="13" />
            <ChevronRight v-else :size="13" />
          </button>
          <div v-if="showThinking || !parsed.thinkingDone" class="think-content">
            {{ parsed.thinking }}
          </div>
        </div>

        <div
          v-if="parsed.answer"
          class="markdown-body"
          :class="{ 'is-streaming': message.streaming && parsed.thinkingDone }"
          v-html="renderedHtml"
          @click="handleContentClick"
        ></div>

        <div v-if="message.stopped" class="stopped-tag">已手动停止生成</div>

        <!-- 错误提示 -->
        <div v-if="message.error" class="error-box">
          <div class="error-box-top">
            <AlertCircle :size="16" />
            <div class="error-box-text">
              <div class="error-title">
                请求异常<span v-if="message.errorCode">（{{ message.errorCode }}）</span>
              </div>
              <div class="error-desc">{{ message.error }}</div>
            </div>
          </div>
          <button
            v-if="isLast && !isStreaming"
            type="button"
            class="btn-retry"
            @click="emit('retry')"
          >
            <RotateCcw :size="13" />
            <span>重试</span>
          </button>
        </div>

        <!-- RAG 知识库参考片段 -->
        <div v-if="message.resources && message.resources.length > 0" class="rag-box">
          <button type="button" class="rag-toggle" @click="showResources = !showResources">
            <BookOpen :size="14" />
            <span>已参考知识库 {{ message.resources.length }} 条片段</span>
            <ChevronDown v-if="showResources" :size="14" />
            <ChevronRight v-else :size="14" />
          </button>
          <div v-if="showResources" class="rag-list">
            <div v-for="(item, idx) in message.resources" :key="idx" class="rag-item">
              <div class="rag-item-head">
                <span class="rag-doc">{{ item.documentName || item.datasetName || '知识库文档' }}</span>
                <span v-if="item.score" class="rag-score">相关度 {{ (item.score * 100).toFixed(0) }}%</span>
              </div>
              <p class="rag-snippet">{{ item.content }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
