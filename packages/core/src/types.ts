export type ProviderId =
  | 'llmgateway'
  | 'zai'
  | 'deepseek'
  | 'qwen'
  | 'minimax'
  | 'moonshot'
  | 'kimi-code'
  | 'openai'
  | 'gemini'
  | 'openrouter'
  | 'nvidia'
  | 'groq'
  | 'cerebras'
  | 'xai'
  | 'mistral'
  | 'together'
  | 'fireworks'
  | 'atlascloud'
  | 'openai-compatible'
  | 'local'
  | 'lmstudio'
  | 'anthropic'

/** How the desktop app groups providers. */
export type ProviderGroup = 'gateway' | 'anthropic-compatible' | 'openai' | 'local' | 'default'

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
  group: ProviderGroup
  /** Environment variables checked, in order, when no key is saved in the app. */
  envKeys: string[]
  /**
   * Model list used by Test Connection when it is not at <baseUrl>/v1/models, as for the
   * Anthropic-compatible endpoints. A custom base URL keeps this path on its own host.
   */
  modelsUrl?: string
  /** Mapping a new profile starts with. Without one, Claude Code would send claude-* ids. */
  defaultModels?: ModelMap
  /** Model picker entries a new profile starts with. */
  suggestedModels?: string[]
  /**
   * OpenAI Chat Completions base URL of an Anthropic-compatible provider, for agents that only speak the
   * OpenAI API. Proxy providers use their own base URL. A custom base URL keeps this path on its own host.
   */
  openaiBaseUrl?: string
  /** The OpenAI base URL also serves the Responses API (needed by Codex). */
  responsesApi?: boolean
  /** Speaks the native Gemini API at this base URL (Gemini CLI). */
  geminiBaseUrl?: string
  /** The provider's own page for creating an API key (or downloading the local server). */
  keyUrl: string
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
  /** Filled from the encrypted key store when profiles are read. Never written to profiles.json. */
  apiKey?: string
  models: ModelMap
  availableModels: string[]
  modelDiscovery?: boolean
}

export type KeySource = 'saved' | 'env'

export interface ResolvedKey {
  key?: string
  source?: KeySource
  /** The variable the key came from, when source is env. */
  env?: string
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
