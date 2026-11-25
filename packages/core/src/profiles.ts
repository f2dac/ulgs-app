import { getProvider } from './providers.ts'
import { readState, writeState } from './store.ts'
import type { Profile } from './types.ts'

const FILE = 'profiles.json'

/** Starting profiles. The LLMGateway one mirrors the known-good settings.json example. */
export const SEED_PROFILES: Profile[] = [
  {
    id: 'llmgateway',
    name: 'LLMGateway',
    provider: 'llmgateway',
    baseUrl: 'https://api.llmgateway.io',
    models: {
      fable: 'moonshotai/kimi-k3.1-pro',
      opus: 'google/gemini-4-neon',
      sonnet: 'glm-5.4[1m]',
      haiku: 'deepseek/deepseek-v4.1-flash-1017',
      smallFast: 'inclusionai/ling-3.1-flash',
    },
    availableModels: [
      'moonshotai/kimi-k3.1-pro',
      'moonshotai/kimi-k3.1-pro-highspeed',
      'google/gemini-4-neon',
      'google-ai-studio/gemini-4-neon',
      'glm-5.4[1m]',
      'glm-5.4',
      'glm-5.3-flash',
      'deepseek/deepseek-v4.1-flash-1017',
      'deepseek/deepseek-v4.1-flash',
      'alibaba/qwen3.8-max',
      'alibaba/qwen3.8-flash',
      'inclusionai/ling-3.1-flash',
      'inclusionai/ling-3.1-flash-1019',
      'meta/muse-spark-open',
      'xai/grok-4.7',
      'minimax/minimax-m3',
      'qwen/qwen3-coder-next',
      'tencent/hy4',
    ],
  },
  {
    id: 'local',
    name: 'Local LLM (Ollama)',
    provider: 'local',
    baseUrl: 'http://localhost:11434/v1',
    apiKey: 'ollama',
    models: {},
    availableModels: [],
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Default)',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    models: {},
    availableModels: [],
  },
]

export function listProfiles(): Profile[] {
  const saved = readState<Profile[] | null>(FILE, null)
  if (saved) return saved
  return structuredClone(SEED_PROFILES)
}

export function getProfile(id: string): Profile {
  const p = listProfiles().find((x) => x.id === id)
  if (!p) throw new Error(`Unknown profile "${id}". Run "llmgw profiles" to see the saved ones.`)
  return p
}

export function findProfile(id: string): Profile | undefined {
  return listProfiles().find((x) => x.id === id)
}

/** Create or update a profile. Fields left out of the patch keep their saved values. */
export function saveProfile(patch: Partial<Profile> & { id: string }): Profile {
  const all = listProfiles()
  const i = all.findIndex((x) => x.id === patch.id)
  const prev = i >= 0 ? all[i] : undefined
  const provider = getProvider(patch.provider ?? prev?.provider ?? patch.id)
  const next: Profile = {
    id: patch.id,
    name: patch.name ?? prev?.name ?? provider.name,
    provider: provider.id,
    baseUrl: provider.baseUrlLocked ? provider.defaultBaseUrl : (patch.baseUrl ?? prev?.baseUrl ?? provider.defaultBaseUrl),
    apiKey: patch.apiKey ?? prev?.apiKey,
    models: { ...(prev?.models ?? {}), ...(patch.models ?? {}) },
    availableModels: [...new Set(patch.availableModels ?? prev?.availableModels ?? [])],
    modelDiscovery: patch.modelDiscovery ?? prev?.modelDiscovery,
  }
  for (const k of Object.keys(next.models) as (keyof Profile['models'])[]) {
    if (!next.models[k]) delete next.models[k]
  }
  if (i >= 0) all[i] = next
  else all.push(next)
  writeState(FILE, all)
  return next
}

export function deleteProfile(id: string): boolean {
  const all = listProfiles()
  const next = all.filter((x) => x.id !== id)
  writeState(FILE, next)
  return next.length !== all.length
}

/** A copy that is safe to show or send to a UI. */
export function redactProfile(p: Profile): Profile & { hasApiKey: boolean } {
  const { apiKey, ...rest } = p
  return { ...rest, hasApiKey: Boolean(apiKey) }
}
