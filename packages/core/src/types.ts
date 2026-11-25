export type ProviderId = 'llmgateway' | 'openai-compatible' | 'local' | 'anthropic'

/** How Claude Code reaches the provider. */
export type Transport =
  | 'anthropic-native' // endpoint speaks Anthropic Messages; point Claude Code straight at it
  | 'proxy' // endpoint speaks OpenAI Chat Completions; route through the local translating proxy
  | 'default' // stock Anthropic; remove every override

export interface ProviderDef {
  id: ProviderId
  name: string
  description: string
  transport: Transport
  defaultBaseUrl: string
  baseUrlLocked: boolean
  needsApiKey: boolean
}

export interface ModelMap {
  opus?: string
  sonnet?: string
  haiku?: string
  fable?: string
  smallFast?: string
}

export interface Profile {
  id: string
  name: string
  provider: ProviderId
  baseUrl: string
  apiKey?: string
  models: ModelMap
  availableModels: string[]
  modelDiscovery?: boolean
}

export type TargetKind = 'user' | 'project'

export interface Target {
  id: string
  kind: TargetKind
  /** Absolute project folder. Empty for the user target. */
  path: string
  label: string
}

export interface ClaudeSettings {
  env?: Record<string, string>
  modelPicker?: { availableModels?: string[]; [k: string]: unknown }
  [k: string]: unknown
}

export interface DiffEntry {
  key: string
  before: string | null
  after: string | null
}

export interface SwitchResult {
  targetId: string
  label: string
  file: string
  status: 'applied' | 'unchanged' | 'dry-run' | 'error'
  changes: DiffEntry[]
  backup?: string
  error?: string
}

export interface ConnectionTestResult {
  success: boolean
  status?: number
  latency: number
  modelCount?: number
  models?: string[]
  error?: string
}

export interface TargetState {
  target: Target
  file: string
  exists: boolean
  baseUrl: string | null
  gateway: string
  error?: string
}
