import { resolveApiKey } from './profiles.ts'
import { getProvider } from './providers.ts'
import { diffSettings, mergeSettings, readSettings, writeSettings, type SettingsPatch } from './settings.ts'
import { settingsFileFor } from './targets.ts'
import type { ModelMap, Profile, SwitchResult, Target, TargetState } from './types.ts'

export const DEFAULT_PORT = 3456

export const MODEL_ENV: Record<keyof ModelMap, string> = {
  opus: 'ANTHROPIC_DEFAULT_OPUS_MODEL',
  sonnet: 'ANTHROPIC_DEFAULT_SONNET_MODEL',
  haiku: 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  fable: 'ANTHROPIC_DEFAULT_FABLE_MODEL',
  smallFast: 'ANTHROPIC_SMALL_FAST_MODEL',
}

/** Every env key llmgw owns. Anything else in settings.json is never touched. */
export const MANAGED_ENV = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  ...Object.values(MODEL_ENV),
  'CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY',
]

export function proxyBaseUrl(profileId: string, port = DEFAULT_PORT): string {
  return `http://127.0.0.1:${port}/proxy/${encodeURIComponent(profileId)}`
}

export interface SwitchOptions {
  dryRun?: boolean
  /** Write project targets to the committed settings.json instead of settings.local.json. */
  shared?: boolean
  port?: number
}

/** The settings patch a profile stands for. */
export function profilePatch(profile: Profile, port = DEFAULT_PORT): SettingsPatch {
  const provider = getProvider(profile.provider)
  const env: Record<string, string | null> = Object.fromEntries(MANAGED_ENV.map((k) => [k, null]))
  if (provider.transport === 'default') return { env, availableModels: null }

  const { key } = resolveApiKey(profile)
  if (provider.needsApiKey && !key) {
    const vars = provider.envKeys.length ? ` or set ${provider.envKeys[0]}` : ''
    throw new Error(`Profile "${profile.id}" has no API key. Save one on the Providers page, run: llmgw connect ${profile.id} --key <key>${vars}`)
  }
  const proxied = provider.transport === 'proxy'
  env.ANTHROPIC_BASE_URL = proxied ? proxyBaseUrl(profile.id, port) : profile.baseUrl
  // Proxied profiles keep the real key inside llmgw: the proxy adds it to each upstream call.
  env.ANTHROPIC_AUTH_TOKEN = proxied ? 'local' : key || 'local'
  for (const [alias, key] of Object.entries(MODEL_ENV) as [keyof ModelMap, string][]) {
    const v = profile.models[alias]
    if (v) env[key] = v
  }
  if (profile.modelDiscovery) env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY = '1'
  return { env, availableModels: profile.availableModels.length ? profile.availableModels : null }
}

function applyPatch(target: Target, patch: SettingsPatch, opts: SwitchOptions): SwitchResult {
  const file = settingsFileFor(target, opts.shared)
  const base = { targetId: target.id, label: target.label, file }
  try {
    const { data } = readSettings(file)
    const next = mergeSettings(data, patch)
    const changes = diffSettings(data, next)
    if (!changes.length) return { ...base, status: 'unchanged', changes }
    if (opts.dryRun) return { ...base, status: 'dry-run', changes }
    const { backup } = writeSettings(file, next)
    return { ...base, status: 'applied', changes, backup }
  } catch (e) {
    return { ...base, status: 'error', changes: [], error: (e as Error).message }
  }
}

/** Apply one profile to many targets. A failing target is reported and the rest still run. */
export function applyProfile(profile: Profile, targets: Target[], opts: SwitchOptions = {}): SwitchResult[] {
  const patch = profilePatch(profile, opts.port)
  return targets.map((t) => applyPatch(t, patch, opts))
}

/** Remove every llmgw-managed key from the targets. */
export function resetTargets(targets: Target[], opts: SwitchOptions = {}): SwitchResult[] {
  const patch: SettingsPatch = {
    env: Object.fromEntries(MANAGED_ENV.map((k) => [k, null])),
    availableModels: null,
  }
  return targets.map((t) => applyPatch(t, patch, opts))
}

/** Name the gateway a base URL belongs to. */
export function gatewayName(baseUrl: string | null, profiles: Profile[] = []): string {
  if (!baseUrl) return 'Anthropic (Default)'
  const m = baseUrl.match(/\/proxy\/([^/]+)\/?$/)
  if (m) {
    const id = decodeURIComponent(m[1]!)
    const p = profiles.find((x) => x.id === id)
    return `${p?.name ?? id} (via proxy)`
  }
  const p = profiles.find((x) => x.baseUrl.replace(/\/+$/, '') === baseUrl.replace(/\/+$/, ''))
  if (p) return p.name
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl
  }
}

/** What each target currently points at. */
export function inspectTargets(targets: Target[], profiles: Profile[] = [], shared = false): TargetState[] {
  return targets.map((target) => {
    const file = settingsFileFor(target, shared)
    try {
      const { exists, data } = readSettings(file)
      const baseUrl = data.env?.ANTHROPIC_BASE_URL ?? null
      return { target, file, exists, baseUrl, gateway: gatewayName(baseUrl, profiles) }
    } catch (e) {
      return { target, file, exists: true, baseUrl: null, gateway: 'unreadable', error: (e as Error).message }
    }
  })
}
