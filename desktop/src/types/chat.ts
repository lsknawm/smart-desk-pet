export interface NodeStep {
  title: string
  nodeType: string
  status: 'started' | 'finished'
}

export interface RetrieverResource {
  datasetName: string
  documentName: string
  content: string
  score: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  streaming?: boolean
  stopped?: boolean
  error?: string
  errorCode?: string
  steps?: NodeStep[]
  resources?: RetrieverResource[]
}

export interface ChatSession {
  id: string
  title: string
  conversationId: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
}

export type PetStyle = 'standard' | 'chibi'

export interface AppSettings {
  backendUrl: string
  userId: string
  alwaysOnTop: boolean
  petStyle: PetStyle
}

export interface BackendHealth {
  checked: boolean
  backendUp: boolean
  difyConfigured: boolean
  difyReachable: boolean
  difyBaseUrl?: string
  message: string
}

export interface AppInfo {
  openingStatement: string
  suggestedQuestions: string[]
  difyConfigured: boolean
}
