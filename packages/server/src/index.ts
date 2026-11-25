import { Elysia } from 'elysia'
import {
  DEFAULT_PORT,
  PROVIDERS,
  addTargets,
  applyProfile,
  chatUrl,
  deleteProfile,
  findProfile,
  getProfile,
  getProvider,
  inspectTargets,
  listProfiles,
  listTargets,
  modelsUrl,
  readSettings,
  redactProfile,
  removeTargets,
  resetTargets,
  resolveTargets,
  saveProfile,
  settingsFileFor,
  testConnection,
  type Profile,
} from '@llmgw/core'
import { anthropicError, cleanModel, convertStream, estimateTokens, toAnthropicResponse, toOpenAIRequest } from './translate.ts'

export * from './translate.ts'

type Json = Record<string, any>

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

const fail = (e: unknown, status = 400) => json({ error: (e as Error).message }, status)

function upstreamKey(profile: Profile, req: Request): string | undefined {
  if (profile.apiKey) return profile.apiKey
  const auth = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? req.headers.get('x-api-key') ?? undefined
  return auth && auth !== 'local' ? auth : undefined
}

async function proxyMessages(profile: Profile, req: Request, body: Json): Promise<Response> {
  const model = String(body.model ?? '')
  const key = upstreamKey(profile, req)
  let upstream: Response
  try {
    upstream = await fetch(chatUrl(profile.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(toOpenAIRequest(body)),
      signal: req.signal,
    })
  } catch (e) {
    return json(anthropicError(502, `Cannot reach ${profile.name} at ${profile.baseUrl}: ${(e as Error).message}`), 502)
  }
  if (!upstream.ok) {
    const text = await upstream.text().catch(() => '')
    let message = text.slice(0, 2000)
    try {
      const j = JSON.parse(text)
      message = j.error?.message ?? (typeof j.error === 'string' ? j.error : message)
    } catch {}
    return json(anthropicError(upstream.status, `${profile.name}: ${message || `HTTP ${upstream.status}`}`), upstream.status)
  }
  if (body.stream && upstream.body) {
    return new Response(convertStream(upstream.body, model), {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' },
    })
  }
  return json(toAnthropicResponse((await upstream.json()) as Json, model))
}

export function createApp() {
  return (
    new Elysia()
      .get('/health', () => ({ ok: true, name: 'llmgw', version: '2.0.0' }))

      // ---------- providers and profiles ----------
      .get('/api/providers', () => {
        const profiles = listProfiles()
        const userUrl = inspectTargets([listTargets()[0]!], profiles)[0]!.baseUrl
        return PROVIDERS.map((p) => {
          const mine = profiles.filter((x) => x.provider === p.id)
          const ready = p.transport === 'default' || mine.some((x) => !p.needsApiKey || x.apiKey)
          const active =
            p.transport === 'default'
              ? !userUrl
              : mine.some((x) => userUrl === x.baseUrl || userUrl?.endsWith(`/proxy/${encodeURIComponent(x.id)}`))
          return { ...p, status: active ? 'active' : ready ? 'connected' : 'disconnected', profiles: mine.map(redactProfile) }
        })
      })
      .get('/api/profiles', () => listProfiles().map(redactProfile))
      .put('/api/profiles/:id', ({ params, body }) => {
        try {
          const b = (body ?? {}) as Json
          if (b.apiKey === '') delete b.apiKey
          return redactProfile(saveProfile({ ...b, id: params.id }))
        } catch (e) {
          return fail(e)
        }
      })
      .delete('/api/profiles/:id', ({ params }) => ({ removed: deleteProfile(params.id) }))
      .post('/api/providers/:id/connect', async ({ params, body }) => {
        try {
          const b = (body ?? {}) as Json
          const provider = getProvider(params.id)
          const profile = saveProfile({ id: b.profileId ?? provider.id, provider: provider.id, baseUrl: b.baseUrl, apiKey: b.apiKey || undefined })
          const test = provider.transport === 'default' ? null : await testConnection(profile.baseUrl, profile.apiKey)
          return { profile: redactProfile(profile), test }
        } catch (e) {
          return fail(e)
        }
      })
      .post('/api/test-connection', async ({ body }) => {
        const b = (body ?? {}) as Json
        const saved = b.profileId ? findProfile(String(b.profileId)) : undefined
        const baseUrl = b.baseUrl || saved?.baseUrl
        if (!baseUrl) return fail(new Error('baseUrl is required'))
        const { models, ...res } = await testConnection(baseUrl, b.apiKey || saved?.apiKey)
        return res
      })
      .get('/api/models', async ({ query }) => {
        try {
          const profile = getProfile(String(query.profile ?? query.provider ?? 'llmgateway'))
          const res = await testConnection(profile.baseUrl, profile.apiKey)
          return { profile: profile.id, success: res.success, error: res.error, models: res.models ?? [], pinned: profile.availableModels }
        } catch (e) {
          return fail(e)
        }
      })

      // ---------- single settings file ----------
      .get('/api/config', ({ query }) => {
        try {
          const [t] = resolveTargets([String(query.target ?? query.scope ?? 'user')])
          const file = settingsFileFor(t!, query.shared === 'true')
          const { exists, data } = readSettings(file)
          const env = { ...(data.env ?? {}) }
          if (env.ANTHROPIC_AUTH_TOKEN) env.ANTHROPIC_AUTH_TOKEN = '********'
          return { file, exists, env, modelPicker: data.modelPicker ?? null }
        } catch (e) {
          return fail(e)
        }
      })

      // ---------- targets and bulk switch ----------
      .get('/api/targets', ({ query }) => inspectTargets(listTargets(), listProfiles(), query.shared === 'true'))
      .post('/api/targets', ({ body }) => {
        const paths = ((body ?? {}) as Json).paths
        if (!Array.isArray(paths) || !paths.length) return fail(new Error('paths must be a non-empty array'))
        return { results: addTargets(paths.map(String)) }
      })
      .delete('/api/targets/:id', ({ params }) => ({ removed: removeTargets([params.id]) }))
      .post('/api/switch', ({ body }) => {
        try {
          const b = (body ?? {}) as Json
          const targets = resolveTargets((b.targetIds ?? []) as string[])
          if (!targets.length) return fail(new Error('Pick at least one target'))
          const opts = { dryRun: Boolean(b.dryRun), shared: Boolean(b.shared), port: b.port }
          return { results: applyProfile(getProfile(String(b.profileId)), targets, opts) }
        } catch (e) {
          return fail(e)
        }
      })
      .post('/api/config/reset', ({ body }) => {
        try {
          const b = (body ?? {}) as Json
          const refs = (b.targetIds ?? (b.scope === 'all' ? ['all'] : [b.scope ?? 'user'])) as string[]
          return { results: resetTargets(resolveTargets(refs), { dryRun: Boolean(b.dryRun), shared: Boolean(b.shared) }) }
        } catch (e) {
          return fail(e)
        }
      })

      // ---------- Anthropic Messages -> OpenAI Chat Completions proxy ----------
      .post('/proxy/:profile/v1/messages', async ({ params, body, request }) => {
        const profile = findProfile(params.profile)
        if (!profile) return json(anthropicError(404, `No llmgw profile named "${params.profile}"`), 404)
        return proxyMessages(profile, request, (body ?? {}) as Json)
      })
      .post('/proxy/:profile/v1/messages/count_tokens', ({ body }) => ({ input_tokens: estimateTokens((body ?? {}) as Json) }))
      .get('/proxy/:profile/v1/models', async ({ params, request }) => {
        const profile = findProfile(params.profile)
        if (!profile) return json(anthropicError(404, `No llmgw profile named "${params.profile}"`), 404)
        const res = await testConnection(profile.baseUrl, upstreamKey(profile, request))
        if (!res.success) return json(anthropicError(res.status ?? 502, res.error ?? 'failed'), res.status ?? 502)
        const data = (res.models ?? []).map((id) => ({ type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' }))
        return { data, has_more: false, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null }
      })
  )
}

const LOCAL_ORIGIN = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|app:\/\/.*|file:\/\/.*|null)$/

/** The API can rewrite settings files, so browsers may only call it from local origins. */
export function guard(fetchApp: (req: Request) => Response | Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin')
    const cors: Record<string, string> = {}
    if (origin) {
      if (!LOCAL_ORIGIN.test(origin)) return json({ error: 'Origin not allowed' }, 403)
      cors['access-control-allow-origin'] = origin
      cors['access-control-allow-methods'] = 'GET,POST,PUT,DELETE,OPTIONS'
      cors['access-control-allow-headers'] = req.headers.get('access-control-request-headers') ?? 'content-type'
      cors.vary = 'Origin'
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const res = await fetchApp(req)
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
    return res
  }
}

export interface ServerOptions {
  port?: number
}

export function startServer(opts: ServerOptions = {}) {
  const app = createApp()
  const fetchApp = app.fetch
  return Bun.serve({
    // 127.0.0.1 keeps it off the network. Docker sets LLMGW_HOST=0.0.0.0 and publishes the port on 127.0.0.1 only.
    hostname: process.env.LLMGW_HOST || '127.0.0.1',
    port: opts.port ?? DEFAULT_PORT,
    idleTimeout: 255,
    fetch: guard((req) => fetchApp(req)),
  })
}

if (import.meta.main) {
  const server = startServer({ port: Number(process.env.PORT) || DEFAULT_PORT })
  console.log(`llmgw server on http://127.0.0.1:${server.port}`)
}
