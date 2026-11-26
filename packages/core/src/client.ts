import type { ConnectionTestResult } from './types.ts'

/** Models URL for a base URL given with or without a trailing /v1. */
export function modelsUrl(baseUrl: string): string {
  const b = baseUrl.trim().replace(/\/+$/, '')
  return /\/v\d+$/.test(b) ? `${b}/models` : `${b}/v1/models`
}

/** Chat completions URL for a base URL given with or without a trailing /v1. */
export function chatUrl(baseUrl: string): string {
  const b = baseUrl.trim().replace(/\/+$/, '')
  return /\/v\d+$/.test(b) ? `${b}/chat/completions` : `${b}/v1/chat/completions`
}

function explain(status: number): string {
  if (status === 400) return 'Rejected (400). Usually an invalid API Key.'
  if (status === 401) return 'Invalid API Key (401)'
  if (status === 403) return 'Access denied for this key (403)'
  if (status === 404) return 'No model list at this URL (404). Check the Base URL.'
  if (status === 429) return 'Rate limited (429)'
  if (status >= 500) return `Provider error (${status})`
  return `HTTP ${status}`
}

export async function testConnection(
  baseUrl: string,
  apiKey?: string,
  timeoutMs = 10_000,
  /** Use this model-list URL instead of <baseUrl>/v1/models. */
  listUrl?: string,
): Promise<ConnectionTestResult> {
  const start = performance.now()
  const ms = () => Math.round(performance.now() - start)
  let url: string
  try {
    url = listUrl || modelsUrl(baseUrl)
    new URL(url)
  } catch {
    return { success: false, latency: 0, error: 'Base URL is not a valid URL' }
  }
  try {
    const res = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey } : {},
      signal: AbortSignal.timeout(timeoutMs),
    })
    const latency = ms()
    if (!res.ok) return { success: false, status: res.status, latency, error: explain(res.status) }
    const body = (await res.json().catch(() => null)) as { data?: { id?: string }[]; models?: { name?: string }[] } | null
    const models = (body?.data?.map((m) => m.id) ?? body?.models?.map((m) => m.name) ?? []).filter(
      (x): x is string => typeof x === 'string',
    )
    return { success: true, status: res.status, latency, modelCount: models.length, models }
  } catch (e) {
    const err = e as Error
    const error =
      err.name === 'TimeoutError'
        ? `Timed out after ${timeoutMs / 1000}s`
        : `Network error: cannot reach ${new URL(url).host}`
    return { success: false, latency: ms(), error }
  }
}
