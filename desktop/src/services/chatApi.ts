import type { AppInfo, BackendHealth, RetrieverResource } from '../types/chat'

export function getDefaultBackendUrl(): string {
  if (typeof window !== 'undefined' && (window.electronAPI?.isElectron || window.location.protocol === 'file:')) {
    return 'http://localhost:8080'
  }
  return ''
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = (url || '').trim()
  if (!trimmed || trimmed === '/') return ''
  return trimmed.replace(/\/+$/, '')
}

export async function fetchHealth(backendUrl: string): Promise<BackendHealth> {
  const base = normalizeBaseUrl(backendUrl)
  try {
    const res = await fetch(`${base}/api/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      return {
        checked: true,
        backendUp: false,
        difyConfigured: false,
        difyReachable: false,
        message: `后端返回 HTTP ${res.status}`,
      }
    }
    const data = await res.json()
    return {
      checked: true,
      backendUp: data.status === 'UP',
      difyConfigured: Boolean(data.difyConfigured),
      difyReachable: Boolean(data.difyReachable),
      difyBaseUrl: data.difyBaseUrl,
      message: data.message || '连接正常',
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络异常'
    return {
      checked: true,
      backendUp: false,
      difyConfigured: false,
      difyReachable: false,
      message: `无法连接后端服务（${base}）：${msg}`,
    }
  }
}

export async function fetchAppInfo(backendUrl: string): Promise<AppInfo> {
  const base = normalizeBaseUrl(backendUrl)
  const fallback: AppInfo = {
    openingStatement: '你好！我是你的智能桌宠助手，支持 RAG 知识库检索问答、多轮连续对话，以及按指令触发飞书群消息推送。',
    suggestedQuestions: [
      '智能桌宠实训项目的实训代号是什么？默认本地端口约定有哪些？',
      '请用表格总结一下四天实训安排，并给出一段 Spring Boot WebClient 调用示例',
      '发送消息到飞书：桌宠桌面端 SSE 流式对话联调成功！',
    ],
    difyConfigured: false,
  }
  try {
    const res = await fetch(`${base}/api/app/info`, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return fallback
    const data = await res.json()
    return {
      openingStatement: data.openingStatement || fallback.openingStatement,
      suggestedQuestions:
        Array.isArray(data.suggestedQuestions) && data.suggestedQuestions.length > 0
          ? data.suggestedQuestions
          : fallback.suggestedQuestions,
      difyConfigured: Boolean(data.difyConfigured),
    }
  } catch {
    return fallback
  }
}

export async function stopChatTask(backendUrl: string, taskId: string, user: string): Promise<void> {
  if (!taskId) return
  const base = normalizeBaseUrl(backendUrl)
  try {
    await fetch(`${base}/api/chat/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId, user }),
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    // Best-effort upstream cancellation
  }
}

export interface StreamHandlers {
  onDelta: (chunk: string, meta: { conversationId?: string; messageId?: string; taskId?: string }) => void
  onStatus: (node: { title: string; nodeType: string; status: 'started' | 'finished'; taskId?: string }) => void
  onDone: (meta: {
    conversationId?: string
    messageId?: string
    taskId?: string
    retrieverResources?: RetrieverResource[]
  }) => void
  onError: (code: string, message: string) => void
}

export async function streamChat(
  backendUrl: string,
  payload: { query: string; conversationId: string; user: string },
  handlers: StreamHandlers,
  signal: AbortSignal
): Promise<void> {
  const base = normalizeBaseUrl(backendUrl)
  let response: Response
  try {
    response = await fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (err) {
    if (signal.aborted) return
    const msg = err instanceof Error ? err.message : '网络连接失败'
    handlers.onError('NETWORK_ERROR', `无法连接到后端服务（${base}）：${msg}`)
    return
  }

  if (!response.ok) {
    let detail = ''
    try {
      detail = await response.text()
    } catch {
      detail = ''
    }
    handlers.onError(`HTTP_${response.status}`, `后端返回异常状态码 HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`)
    return
  }

  if (!response.body) {
    handlers.onError('EMPTY_STREAM', '后端未返回有效的流式响应体')
    return
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let receivedDoneOrError = false

  const dispatchBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/)
    let eventName = 'message'
    const dataLines: string[] = []

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }

    if (dataLines.length === 0) return
    const dataStr = dataLines.join('\n')
    if (dataStr === '[DONE]') return

    try {
      const parsed = JSON.parse(dataStr)
      const type = parsed.type || eventName

      if (type === 'delta' || eventName === 'message') {
        if (typeof parsed.answer === 'string' && parsed.answer.length > 0) {
          handlers.onDelta(parsed.answer, {
            conversationId: parsed.conversationId,
            messageId: parsed.messageId,
            taskId: parsed.taskId,
          })
        }
      } else if (type === 'status' || eventName === 'status') {
        handlers.onStatus({
          title: parsed.nodeTitle || '执行中',
          nodeType: parsed.nodeType || '',
          status: parsed.status === 'finished' ? 'finished' : 'started',
          taskId: parsed.taskId,
        })
      } else if (type === 'done' || eventName === 'done') {
        receivedDoneOrError = true
        handlers.onDone({
          conversationId: parsed.conversationId,
          messageId: parsed.messageId,
          taskId: parsed.taskId,
          retrieverResources: Array.isArray(parsed.retrieverResources) ? parsed.retrieverResources : undefined,
        })
      } else if (type === 'error' || eventName === 'error') {
        receivedDoneOrError = true
        handlers.onError(parsed.code || 'STREAM_ERROR', parsed.message || '流式对话发生未知错误')
      }
    } catch {
      // Ignore malformed/non-JSON keepalive frames
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        if (block.trim()) dispatchBlock(block)
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      dispatchBlock(buffer)
    }
    if (!receivedDoneOrError && !signal.aborted) {
      handlers.onDone({})
    }
  } catch (err) {
    if (signal.aborted) return
    const msg = err instanceof Error ? err.message : '流式连接意外中断'
    handlers.onError('STREAM_INTERRUPTED', `流式传输中断：${msg}`)
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // ignore
    }
  }
}
