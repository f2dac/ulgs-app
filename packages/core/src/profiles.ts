import { testConnection } from './client.ts'
import { getProvider, providerModelsUrl } from './providers.ts'
import { deleteSecret, loadSecrets, setSecret } from './secrets.ts'
import { readState, writeState } from './store.ts'
import type { ConnectionTestResult, Profile, ResolvedKey } from './types.ts'

const FILE = 'profiles.json'

/** Starting profiles. The LLMGateway one mirrors the known-good settings.json example. */
export const SEED_PROFILES: Profile[] = [
  {
    id: 'llmgateway',
    name: 'LLMGateway',
    provider: 'llmgateway',
    baseUrl: 'https://api.llmgateway.io',
    // Canonical ids from GET /v1/models. LLMGateway coding plans reject provider-prefixed ids
    // such as "moonshotai/kimi-k3.1-pro" (permission_error), so the seed uses the bare ids.
    models: {
      fable: 'gemini-4-neon',
      opus: 'kimi-k3.1-pro',
      sonnet: 'glm-5.3',
      haiku: 'deepseek-v4.1-flash-1017',
      smallFast: 'ling-3.1-flash',
    },
    availableModels: [
      'kimi-k3.1-pro',
      'kimi-k3.1-pro-highspeed',
      'gemini-4-neon',
      'glm-5.3',
      'glm-5.3-flash',
      'deepseek-v4.1-flash-1017',
      'deepseek-v4.1-flash',
      'ling-3.1-flash',
      'minimax-m3',
      'qwen3-coder-flash',
    ],
  },
  {
    id: 'local',
    name: 'Local LLM (Ollama)',
    provider: 'local',
    baseUrl: 'http://localhost:11434/v1',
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

/** profiles.json as stored: no API keys. Plain-text keys left by v2.0 move to the encrypted store. */
function readProfiles(): Profile[] {
  const saved = readState<Profile[] | null>(FILE, null)
  if (!saved) return structuredClone(SEED_PROFILES)
  const legacy = saved.filter((p) => typeof p.apiKey === 'string' && p.apiKey)
  if (legacy.length) {
    for (const p of legacy) setSecret(p.id, p.apiKey!)
    writeProfiles(saved)
  }
  for (const p of saved) delete p.apiKey
  return saved
}

function writeProfiles(all: Profile[]): void {
  writeState(
    FILE,
    all.map(({ apiKey, ...rest }) => rest),
  )
}

/** Saved profiles, each with the API key saved for it in the app (decrypted), if any. */
export function listProfiles(): Profile[] {
  const all = readProfiles()
  const keys = loadSecrets()
  for (const p of all) if (keys[p.id]) p.apiKey = keys[p.id]
  return all
}

export function getProfile(id: string): Profile {
  const p = listProfiles().find((x) => x.id === id)
  if (!p) throw new Error(`Unknown profile "${id}". Run "llmgw profiles" to see the saved ones.`)
  return p
}

export function findProfile(id: string): Profile | undefined {
  return listProfiles().find((x) => x.id === id)
}

export type ProfilePatch = Partial<Omit<Profile, 'apiKey'>> & {
  id: string
  /** A string saves (encrypted), null removes the saved key, undefined keeps it. */
  apiKey?: string | null
}

/** Create or update a profile. Fields left out of the patch keep their saved values. */
export function saveProfile(patch: ProfilePatch): Profile {
  const all = listProfiles()
  const i = all.findIndex((x) => x.id === patch.id)
  const prev = i >= 0 ? all[i] : undefined
  const provider = getProvider(patch.provider ?? prev?.provider ?? patch.id)
  const next: Profile = {
    id: patch.id,
    name: patch.name ?? prev?.name ?? provider.name,
    provider: provider.id,
    baseUrl: provider.baseUrlLocked ? provider.defaultBaseUrl : (patch.baseUrl ?? prev?.baseUrl ?? provider.defaultBaseUrl),
    apiKey: patch.apiKey === null ? undefined : (patch.apiKey?.trim() || prev?.apiKey),
    // A new profile starts from the provider's suggested mapping so Claude Code never sends claude-* ids to it.
    models: { ...(prev?.models ?? provider.defaultModels ?? {}), ...(patch.models ?? {}) },
    availableModels: [...new Set(patch.availableModels ?? prev?.availableModels ?? provider.suggestedModels ?? [])],
    modelDiscovery: patch.modelDiscovery ?? prev?.modelDiscovery,
  }
  for (const k of Object.keys(next.models) as (keyof Profile['models'])[]) {
    if (!next.models[k]) delete next.models[k]
  }
  if (i >= 0) all[i] = next
  else all.push(next)
  if (patch.apiKey === null) deleteSecret(next.id)
  else if (patch.apiKey?.trim()) setSecret(next.id, patch.apiKey.trim())
  writeProfiles(all)
  return next
}

export function deleteProfile(id: string): boolean {
  const all = listProfiles()
  const next = all.filter((x) => x.id !== id)
  writeProfiles(next)
  deleteSecret(id)
  return next.length !== all.length
}

/**
 * The key a profile uses: the one saved in the app first, then the provider's environment
 * variables (for example LLMGW_API_KEY), then LLMGW_KEY_<PROFILE_ID>.
 */
export function resolveApiKey(p: Profile, env: Record<string, string | undefined> = process.env): ResolvedKey {
  if (p.apiKey) return { key: p.apiKey, source: 'saved' }
  const provider = getProvider(p.provider)
  const names = [...provider.envKeys, `LLMGW_KEY_${p.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`]
  for (const name of names) {
    const v = env[name]?.trim()
    if (v) return { key: v, source: 'env', env: name }
  }
  return {}
}

export interface RedactedProfile extends Omit<Profile, 'apiKey'> {
  hasApiKey: boolean
  keySource: ResolvedKey['source'] | null
  keyEnv: string | null
  /** Last four characters, for recognising which key is saved. */
  keyHint: string | null
}

/** A copy that is safe to show or send to a UI. */
export function redactProfile(p: Profile): RedactedProfile {
  const { apiKey, ...rest } = p
  const r = resolveApiKey(p)
  return {
    ...rest,
    hasApiKey: Boolean(r.key),
    keySource: r.source ?? null,
    keyEnv: r.env ?? null,
    keyHint: r.key && r.key.length >= 12 ? `…${r.key.slice(-4)}` : null,
  }
}

/** Test Connection for a profile, with optional unsaved overrides from a form. */
export function testProfile(p: Profile, override: { baseUrl?: string; apiKey?: string } = {}): Promise<ConnectionTestResult> {
  const baseUrl = override.baseUrl || p.baseUrl
  const provider = getProvider(p.provider)
  return testConnection(baseUrl, override.apiKey || resolveApiKey(p).key, 10_000, providerModelsUrl(provider, baseUrl))
}
