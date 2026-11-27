import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { projectSettingsPath, readSettings, saveProfile } from '@llmgw/core'
import { StreamConverter, startServer, toAnthropicResponse, toOpenAIRequest } from '../src/index.ts'

describe('translate request', () => {
  test('system, tools, tool results and model suffix', () => {
    const out = toOpenAIRequest({
      model: 'glm-5.4[1m]',
      max_tokens: 100,
      stream: true,
      system: [{ type: 'text', text: 'You are helpful.' }],
      tools: [{ name: 'Read', description: 'read a file', input_schema: { type: 'object', properties: { path: { type: 'string' } } } }],
      tool_choice: { type: 'any' },
      messages: [
        { role: 'user', content: 'open a.txt' },
        { role: 'assistant', content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'ok' }, { type: 'tool_use', id: 't1', name: 'Read', input: { path: 'a.txt' } }] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'hello' }] }, { type: 'text', text: 'thanks' }] },
      ],
    })
    expect(out.model).toBe('glm-5.4')
    expect(out.stream_options).toEqual({ include_usage: true })
    expect(out.tool_choice).toBe('required')
    expect(out.tools[0].function.name).toBe('Read')
    expect(out.messages).toEqual([
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'open a.txt' },
      { role: 'assistant', content: 'ok', tool_calls: [{ id: 't1', type: 'function', function: { name: 'Read', arguments: '{"path":"a.txt"}' } }] },
      { role: 'tool', tool_call_id: 't1', content: 'hello' },
      { role: 'user', content: 'thanks' },
    ])
  })
})

describe('translate response', () => {
  test('text and tool calls', () => {
    const r = toAnthropicResponse(
      {
        choices: [{ finish_reason: 'tool_calls', message: { content: 'let me look', tool_calls: [{ id: 'c1', function: { name: 'Read', arguments: '{"path":"a"}' } }] } }],
        usage: { prompt_tokens: 7, completion_tokens: 3 },
      },
      'm',
    )
    expect(r.stop_reason).toBe('tool_use')
    expect(r.content).toEqual([{ type: 'text', text: 'let me look' }, { type: 'tool_use', id: 'c1', name: 'Read', input: { path: 'a' } }])
    expect(r.usage).toEqual({ input_tokens: 7, output_tokens: 3 })
  })
})

const types = (sse: string) => sse.split('\n').filter((l) => l.startsWith('event: ')).map((l) => l.slice(7))

describe('stream converter', () => {
  test('text then tool call produces ordered blocks', () => {
    const c = new StreamConverter('m')
    let s = ''
    s += c.push({ choices: [{ delta: { role: 'assistant', content: 'Hel' } }] })
    s += c.push({ choices: [{ delta: { content: 'lo' } }] })
    s += c.push({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'Read', arguments: '' } }] } }] })
    s += c.push({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"path":' } }] } }] })
    s += c.push({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] } }] })
    s += c.push({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })
    s += c.push({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 9 } })
    s += c.end()
    expect(types(s)).toEqual([
      'message_start', 'ping',
      'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop',
      'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop',
      'message_delta', 'message_stop',
    ])
    expect(s).toContain('"stop_reason":"tool_use"')
    expect(s).toContain('"output_tokens":9')
    expect(s).toContain('"partial_json":"{\\"path\\":"')
    expect(c.end()).toBe('')
  })
})

describe('server', () => {
  let root: string
  let upstream: ReturnType<typeof Bun.serve>
  let server: ReturnType<typeof startServer>
  let base: string
  let seen: any
  let site: ReturnType<typeof Bun.serve>
  const prevSite = process.env.ULGS_SITE_URL

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'llmgw-srv-'))
    process.env.LLMGW_FAKE_HOME = path.join(root, 'home')
    // Fake ULGS website: this computer is already signed in and gets a seat.
    const grant = {
      entitlement: { tier: 'personal', maxActiveClients: 1, via: null, trial: { startedAt: null, endsAt: null, active: false, used: true } },
      lease: { token: 'lease', expiresAt: new Date(Date.now() + 900_000).toISOString() },
      heartbeatSeconds: 300,
    }
    site = Bun.serve({
      port: 0,
      fetch(req) {
        if (req.headers.get('authorization') !== 'Bearer ulgs_s_test') return Response.json({ code: 'SESSION_ENDED', error: 'Signed out' }, { status: 401 })
        return Response.json({ ...grant, user: { email: 'test@example.com', name: null } })
      },
    })
    process.env.ULGS_SITE_URL = `http://127.0.0.1:${site.port}`
    mkdirSync(path.join(root, 'home', '.llmgw'), { recursive: true })
    writeFileSync(path.join(root, 'home', '.llmgw', 'account.json'), JSON.stringify({ deviceId: 'dev-test', sessionToken: 'ulgs_s_test' }))
    upstream = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url)
        if (url.pathname === '/v1/models') return Response.json({ data: [{ id: 'qwen3-coder' }] })
        seen = await req.json()
        if (seen.model === 'boom') return Response.json({ error: { message: 'model not found' } }, { status: 404 })
        if (!seen.stream) return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'pong' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
        const chunks = [
          { choices: [{ delta: { content: 'po' } }] },
          { choices: [{ delta: { content: 'ng' }, finish_reason: 'stop' }] },
        ]
        return new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n', {
          headers: { 'content-type': 'text/event-stream' },
        })
      },
    })
    saveProfile({ id: 'local', baseUrl: `http://127.0.0.1:${upstream.port}/v1` })
    server = startServer({ port: 0 })
    base = `http://127.0.0.1:${server.port}`
  })
  afterAll(() => {
    server.stop(true)
    upstream.stop(true)
    site.stop(true)
    rmSync(root, { recursive: true, force: true })
    delete process.env.LLMGW_FAKE_HOME
    if (prevSite === undefined) delete process.env.ULGS_SITE_URL
    else process.env.ULGS_SITE_URL = prevSite
  })

  const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  test('switching needs a seat; a saved session claims one', async () => {
    const blocked = await post('/api/switch', { profileId: 'local', targetIds: ['user'] })
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toMatchObject({ code: 'NOT_ACTIVATED' })
    expect((await post('/api/switch', { profileId: 'local', targetIds: ['user'], dryRun: true })).status).toBe(200)
    const acct = (await (await fetch(`${base}/api/account`)).json()) as any
    expect(acct).toMatchObject({ phase: 'active', user: { email: 'test@example.com' }, entitlement: { tier: 'personal' } })
    expect(JSON.stringify(acct)).not.toContain('ulgs_s_test')
  })

  test('health, providers, test-connection', async () => {
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ ok: true })
    const providers = (await (await fetch(`${base}/api/providers`)).json()) as any[]
    expect(providers.map((p) => p.id)).toEqual([
      'llmgateway', 'zai', 'deepseek', 'qwen', 'minimax', 'moonshot', 'kimi-code',
      'openai', 'gemini', 'openrouter', 'nvidia', 'groq', 'cerebras', 'xai', 'mistral', 'together', 'fireworks', 'atlascloud',
      'openai-compatible', 'local', 'lmstudio', 'anthropic',
    ])
    expect(providers.find((p) => p.id === 'anthropic').status).toBe('active')
    expect(providers.find((p) => p.id === 'llmgateway').status).toBe('disconnected')
    const t = (await (await post('/api/test-connection', { profileId: 'local' })).json()) as any
    expect(t).toMatchObject({ success: true, modelCount: 1 })
    expect(t.models).toBeUndefined()
  })

  test('never returns api keys; saves, keeps and clears them', async () => {
    const put = (body: unknown) => fetch(`${base}/api/profiles/llmgateway`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const saved = (await (await put({ apiKey: 'llmgtwy_TOPSECRET_123456' })).json()) as any
    expect(saved).toMatchObject({ hasApiKey: true, keySource: 'saved', keyHint: '…3456' })
    for (const p of ['/api/profiles', '/api/providers', '/api/targets', '/api/config?target=user']) {
      expect(await (await fetch(base + p)).text()).not.toContain('TOPSECRET')
    }
    expect(((await (await put({ apiKey: '' })).json()) as any).keySource).toBe('saved')
    expect(((await (await put({ clearApiKey: true })).json()) as any).hasApiKey).toBe(false)
  })

  test('select makes a provider active and switches enabled agents', async () => {
    const put = (p: string, body: unknown) => fetch(`${base}${p}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    await put('/api/profiles/llmgateway', { apiKey: 'llmgtwy_SELECT_123456789' })
    await put('/api/agents/aider', { enabled: true })
    const sel = (await (await post('/api/select', { profileId: 'llmgateway' })).json()) as any
    expect(sel.agents.map((a: any) => [a.agentId, a.status])).toEqual([
      ['claude-code', 'applied'],
      ['aider', 'applied'],
    ])
    const providers = (await (await fetch(`${base}/api/providers`)).json()) as any[]
    expect(providers.find((p) => p.id === 'llmgateway').status).toBe('active')
    expect(providers.find((p) => p.id === 'llmgateway').keyUrl).toMatch(/^https:/)
    const list = (await (await fetch(`${base}/api/agents`)).json()) as any
    expect(list.activeProfileId).toBe('llmgateway')
    expect(list.agents).toHaveLength(21)
    expect(JSON.stringify(list)).not.toContain('SELECT_123456789')
    const back = (await (await post('/api/select', { profileId: 'anthropic' })).json()) as any
    expect(back.agents.find((a: any) => a.agentId === 'aider').status).toBe('reset')
    await put('/api/agents/aider', { enabled: false })
    await put('/api/profiles/llmgateway', { clearApiKey: true })
  })

  test('install runs the command and streams its log', async () => {
    process.env.LLMGW_FAKE_INSTALL = '1'
    const start = (await (await post('/api/agents/codex/install', {})).json()) as any
    expect(start.command).toContain('npm install -g @openai/codex')
    let job: any
    for (let i = 0; i < 150 && !job?.done; i++) {
      job = await (await fetch(`${base}/api/jobs/${start.jobId}`)).json()
      if (!job.done) await Bun.sleep(100)
    }
    delete process.env.LLMGW_FAKE_INSTALL
    expect(job.exitCode).toBe(0)
    expect(job.lines.join('\n')).toContain('simulated install')
    const more = (await (await fetch(`${base}/api/jobs/${start.jobId}?since=${job.total}`)).json()) as any
    expect(more.lines).toEqual([])
  }, 30000)

  test('targets and bulk switch', async () => {
    const dirs = ['a', 'b', 'c'].map((n) => {
      const d = path.join(root, 'p', n)
      mkdirSync(d, { recursive: true })
      return d
    })
    const added = (await (await post('/api/targets', { paths: dirs })).json()) as any
    expect(added.results.map((r: any) => r.status)).toEqual(['added', 'added', 'added'])
    const sw = (await (await post('/api/switch', { profileId: 'local', targetIds: ['a', 'c'], port: server.port })).json()) as any
    expect(sw.results.map((r: any) => r.status)).toEqual(['applied', 'applied'])
    expect(readSettings(projectSettingsPath(dirs[0]!)).data.env?.ANTHROPIC_BASE_URL).toBe(`${base}/proxy/local`)
    const list = (await (await fetch(`${base}/api/targets`)).json()) as any[]
    expect(list.map((s) => s.gateway)).toEqual(['Anthropic (Default)', 'Local LLM (Ollama) (via proxy)', 'Anthropic (Default)', 'Local LLM (Ollama) (via proxy)'])
    const bad = await post('/api/switch', { profileId: 'local', targetIds: ['ghost'] })
    expect(bad.status).toBe(400)
  })

  test('proxy: non-stream, stream, upstream error, count_tokens, models', async () => {
    const msg = { model: 'qwen3-coder[1m]', max_tokens: 10, messages: [{ role: 'user', content: 'ping' }] }
    const r = (await (await post('/proxy/local/v1/messages', msg)).json()) as any
    expect(r.content[0].text).toBe('pong')
    expect(seen.model).toBe('qwen3-coder')

    const s = await post('/proxy/local/v1/messages', { ...msg, stream: true })
    expect(s.headers.get('content-type')).toContain('text/event-stream')
    const text = await s.text()
    expect(types(text)).toEqual(['message_start', 'ping', 'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop', 'message_delta', 'message_stop'])

    const e = await post('/proxy/local/v1/messages', { ...msg, model: 'boom' })
    expect(e.status).toBe(404)
    expect(((await e.json()) as any).error.type).toBe('not_found_error')

    expect(((await (await post('/proxy/local/v1/messages/count_tokens', msg)).json()) as any).input_tokens).toBeGreaterThan(0)
    expect(((await (await fetch(`${base}/proxy/local/v1/models`)).json()) as any).data[0].id).toBe('qwen3-coder')
    expect((await post('/proxy/ghost/v1/messages', msg)).status).toBe(404)
  })

  test('foreign web origins are refused, local ones get CORS', async () => {
    expect((await fetch(`${base}/api/profiles`, { headers: { origin: 'https://evil.example' } })).status).toBe(403)
    const ok = await fetch(`${base}/api/profiles`, { headers: { origin: 'http://localhost:3000' } })
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:3000')
    const pre = await fetch(`${base}/api/switch`, { method: 'OPTIONS', headers: { origin: 'http://localhost:3000', 'access-control-request-headers': 'content-type' } })
    expect(pre.status).toBe(204)
  })
})
