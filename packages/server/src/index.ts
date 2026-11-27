import { Elysia } from 'elysia'
import {
  DEFAULT_PORT,
  applyAgent,
  getActiveProfileId,
  getAgent,
  listAgents,
  resetAgent,
  selectProfile,
  setAgentEnabled,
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
  resolveApiKey,
  removeTargets,
  resetTargets,
  resolveTargets,
  saveProfile,
  settingsFileFor,
  testConnection,
  testProfile,
  type Profile,
} from '@llmgw/core'
import { activateAccount, cancelSignIn, getAccount, seatActive, signOutAccount, startSignIn } from './account.ts'
import { listJobs, readJob, startInstall } from './jobs.ts'
import { anthropicError, cleanModel, convertStream, estimateTokens, toAnthropicResponse, toOpenAIRequest } from './translate.ts'

export * from './translate.ts'

type Json = Record<string, any>

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

const fail = (e: unknown, status = 400) => json({ error: (e as Error).message }, status)

/** Switching needs a signed-in account holding a seat on this computer. Dry runs stay open. */
const needSeat = (body: unknown) =>
  seatActive() || ((body ?? {}) as Json).dryRun
    ? undefined
    : json({ error: 'Sign in to ULGS on this computer to switch providers', code: 'NOT_ACTIVATED' }, 403)

function upstreamKey(profile: Profile, req: Request): string | undefined {
  const saved = resolveApiKey(profile).key
  if (saved) return saved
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
      .get('/health', () => ({ ok: true, name: 'llmgw', version: '2.1.0' }))

      // ---------- ULGS account (browser sign-in, seat) ----------
      .get('/api/account', () => getAccount())
      .post('/api/account/signin', () => startSignIn())
      .post('/api/account/cancel', () => cancelSignIn())
      .post('/api/account/activate', ({ body }) => activateAccount(Boolean(((body ?? {}) as Json).takeOver)))
      .post('/api/account/signout', () => signOutAccount())

      // ---------- providers and profiles ----------
      .get('/api/providers', () => {
        const profiles = listProfiles()
        const userUrl = inspectTargets([listTargets()[0]!], profiles)[0]!.baseUrl
        const activeId = getActiveProfileId()
        return PROVIDERS.map((p) => {
          const mine = profiles.filter((x) => x.provider === p.id)
          const ready = p.transport === 'default' || mine.some((x) => !p.needsApiKey || resolveApiKey(x).key)
          // The provider picked with Select; before any Select, whatever Claude Code points at.
          const active = activeId
            ? mine.some((x) => x.id === activeId)
            : p.transport === 'default'
              ? !userUrl
              : mine.some((x) => userUrl === x.baseUrl || userUrl?.endsWith(`/proxy/${encodeURIComponent(x.id)}`))
          return { ...p, status: active ? 'active' : ready ? 'connected' : 'disconnected', profiles: mine.map(redactProfile) }
        })
      })
      .get('/api/profiles', () => listProfiles().map(redactProfile))
      .put('/api/profiles/:id', ({ params, body }) => {
        try {
          const b = (body ?? {}) as Json
          // An empty field keeps the saved key; clearApiKey removes it.
          if (b.clearApiKey) b.apiKey = null
          else if (typeof b.apiKey !== 'string' || !b.apiKey.trim()) delete b.apiKey
          delete b.clearApiKey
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
          const test = provider.transport === 'default' ? null : await testProfile(profile)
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
        const providerId = saved?.provider ?? b.provider ?? b.profileId
        let draft: Profile | undefined = saved
        if (!draft && providerId) {
          try {
            draft = { id: String(b.profileId ?? providerId), name: '', provider: getProvider(String(providerId)).id, baseUrl, models: {}, availableModels: [] }
          } catch {}
        }
        const { models, ...res } = draft
          ? await testProfile(draft, { baseUrl, apiKey: b.apiKey || undefined })
          : await testConnection(baseUrl, b.apiKey || undefined)
        return res
      })
      .get('/api/models', async ({ query }) => {
        try {
          const profile = getProfile(String(query.profile ?? query.provider ?? 'llmgateway'))
          const res = await testProfile(profile)
          return { profile: profile.id, success: res.success, error: res.error, models: res.models ?? [], pinned: profile.availableModels }
        } catch (e) {
          return fail(e)
        }
      })

      // ---------- active provider and agents ----------
      .post('/api/select', ({ body }) => {
        const blocked = needSeat(body)
        if (blocked) return blocked
        try {
          const b = (body ?? {}) as Json
          const profile = getProfile(String(b.profileId))
          return selectProfile(profile, { dryRun: Boolean(b.dryRun), port: b.port, agents: Array.isArray(b.agents) ? b.agents.map(String) : undefined })
        } catch (e) {
          return fail(e)
        }
      })
      .get('/api/agents', () => {
        const activeProfileId = getActiveProfileId()
        const profile = activeProfileId ? findProfile(activeProfileId) : undefined
        return { activeProfileId, agents: listAgents(profile ?? null) }
      })
      .put('/api/agents/:id', ({ params, body }) => {
        try {
          return { enabled: setAgentEnabled(params.id, Boolean(((body ?? {}) as Json).enabled)) }
        } catch (e) {
          return fail(e)
        }
      })
      .post('/api/agents/:id/apply', ({ params, body }) => {
        const blocked = needSeat(body)
        if (blocked) return blocked
        try {
          const b = (body ?? {}) as Json
          const id = String(b.profileId ?? getActiveProfileId() ?? '')
          if (!id) return fail(new Error('Pick the active provider first (Providers → Select)'))
          return applyAgent(getAgent(params.id), getProfile(id), { dryRun: Boolean(b.dryRun), port: b.port })
        } catch (e) {
          return fail(e)
        }
      })
      .post('/api/agents/:id/install', ({ params }) => {
        try {
          const job = startInstall(params.id)
          return { jobId: job.id, command: job.command }
        } catch (e) {
          return fail(e)
        }
      })
      .get('/api/jobs', () => listJobs())
      .get('/api/jobs/:id', ({ params, query }) => readJob(params.id, Number(query.since) || 0) ?? fail(new Error('No such job'), 404))
      .post('/api/agents/:id/reset', ({ params, body }) => {
        try {
          return resetAgent(getAgent(params.id), { dryRun: Boolean(((body ?? {}) as Json).dryRun) })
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
        const blocked = needSeat(body)
        if (blocked) return blocked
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
