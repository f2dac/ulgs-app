import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  addTargets,
  applyProfile,
  getProfile,
  inspectTargets,
  listProfiles,
  listTargets,
  mergeSettings,
  modelsUrl,
  projectSettingsPath,
  readSettings,
  removeTargets,
  resetTargets,
  resolveTargets,
  saveProfile,
  testConnection,
  userSettingsPath,
} from '../src/index.ts'

let root: string
const proj = (n: string) => {
  const d = path.join(root, 'projects', n)
  mkdirSync(d, { recursive: true })
  return d
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'llmgw-'))
  process.env.LLMGW_FAKE_HOME = path.join(root, 'home')
  delete process.env.LLMGW_HOME
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  delete process.env.LLMGW_FAKE_HOME
})

describe('paths', () => {
  test('project file defaults to settings.local.json on both OS styles', () => {
    expect(projectSettingsPath('C:\\dev\\app', false, path.win32)).toBe('C:\\dev\\app\\.claude\\settings.local.json')
    expect(projectSettingsPath('/Users/a/app', true, path.posix)).toBe('/Users/a/app/.claude/settings.json')
    expect(userSettingsPath()).toBe(path.join(root, 'home', '.claude', 'settings.json'))
  })
  test('models url with and without /v1', () => {
    expect(modelsUrl('https://api.llmgateway.io')).toBe('https://api.llmgateway.io/v1/models')
    expect(modelsUrl('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1/models')
  })
})

describe('settings merge', () => {
  test('keeps unrelated keys and removes nulls', () => {
    const before = { permissions: { allow: ['Bash'] }, env: { FOO: '1', ANTHROPIC_BASE_URL: 'x' }, modelPicker: { other: true } }
    const after = mergeSettings(before, { env: { ANTHROPIC_BASE_URL: null, ANTHROPIC_AUTH_TOKEN: 't' }, availableModels: ['a', 'a', 'b'] })
    expect(after).toEqual({
      permissions: { allow: ['Bash'] },
      env: { FOO: '1', ANTHROPIC_AUTH_TOKEN: 't' },
      modelPicker: { other: true, availableModels: ['a', 'b'] },
    })
    expect(before.env.ANTHROPIC_BASE_URL).toBe('x')
  })
})

describe('targets', () => {
  test('add several, dedupe, report bad paths, remove', () => {
    const a = proj('alpha')
    const b = proj('beta')
    const out = addTargets([a, b, a, path.join(root, 'nope')])
    expect(out.map((o) => o.status)).toEqual(['added', 'added', 'exists', 'error'])
    expect(listTargets().map((t) => t.id)).toEqual(['user', 'alpha', 'beta'])
    expect(resolveTargets(['all'])).toHaveLength(3)
    expect(resolveTargets(['beta', a]).map((t) => t.id)).toEqual(['beta', 'alpha'])
    expect(() => resolveTargets(['ghost'])).toThrow()
    expect(removeTargets(['alpha']).map((t) => t.id)).toEqual(['alpha'])
    expect(listTargets()).toHaveLength(2)
  })
  test('same folder name gets a distinct id', () => {
    const a = proj('x/app')
    const b = proj('y/app')
    expect(addTargets([a, b]).map((o) => o.target?.id)).toEqual(['app', 'app-2'])
  })
})

describe('switch engine', () => {
  test('applies one profile to many targets; one broken file does not stop the rest', () => {
    const [a, b, c] = [proj('a'), proj('b'), proj('c')]
    addTargets([a!, b!, c!])
    mkdirSync(path.join(a!, '.claude'))
    writeFileSync(projectSettingsPath(a!), JSON.stringify({ permissions: { allow: ['Read'] }, env: { KEEP: 'me' } }))
    mkdirSync(path.join(b!, '.claude'))
    writeFileSync(projectSettingsPath(b!), '{ broken json')
    saveProfile({ id: 'llmgateway', apiKey: 'llmgtwy_SECRET_1234567890' })

    const dry = applyProfile(getProfile('llmgateway'), resolveTargets(['projects']), { dryRun: true })
    expect(dry.map((r) => r.status)).toEqual(['dry-run', 'error', 'dry-run'])
    expect(existsSync(projectSettingsPath(c!))).toBe(false)

    const res = applyProfile(getProfile('llmgateway'), resolveTargets(['projects']))
    expect(res.map((r) => r.status)).toEqual(['applied', 'error', 'applied'])
    expect(readFileSync(projectSettingsPath(b!), 'utf8')).toBe('{ broken json')
    expect(JSON.stringify(res)).not.toContain('llmgtwy_SECRET_1234567890')

    const sa = readSettings(projectSettingsPath(a!)).data
    expect(sa.permissions).toEqual({ allow: ['Read'] })
    expect(sa.env?.KEEP).toBe('me')
    expect(sa.env?.ANTHROPIC_BASE_URL).toBe('https://api.llmgateway.io')
    expect(sa.env?.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('glm-5.4[1m]')
    expect(sa.modelPicker?.availableModels).toHaveLength(18)
    expect(res[0]!.backup).toBe(`${projectSettingsPath(a!)}.bak`)
    expect(JSON.parse(readFileSync(res[0]!.backup!, 'utf8')).env).toEqual({ KEEP: 'me' })

    expect(applyProfile(getProfile('llmgateway'), resolveTargets(['a']))[0]!.status).toBe('unchanged')
    expect(inspectTargets(resolveTargets(['a']), listProfiles())[0]!.gateway).toBe('LLMGateway')
  })

  test('proxy profile points at the local proxy; anthropic and reset clean up', () => {
    const a = proj('a')
    addTargets([a])
    saveProfile({ id: 'local', models: { sonnet: 'qwen3-coder' } })
    applyProfile(getProfile('local'), resolveTargets(['a']), { port: 4000 })
    let s = readSettings(projectSettingsPath(a)).data
    expect(s.env?.ANTHROPIC_BASE_URL).toBe('http://127.0.0.1:4000/proxy/local')
    expect(s.env?.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('qwen3-coder')
    expect(inspectTargets(resolveTargets(['a']), listProfiles())[0]!.gateway).toBe('Local LLM (Ollama) (via proxy)')

    applyProfile(getProfile('anthropic'), resolveTargets(['a']))
    s = readSettings(projectSettingsPath(a)).data
    expect(s.env).toBeUndefined()

    applyProfile(getProfile('local'), resolveTargets(['a']))
    expect(resetTargets(resolveTargets(['a']))[0]!.status).toBe('applied')
    expect(readSettings(projectSettingsPath(a)).data).toEqual({})
  })

  test('missing key is a clear error', () => {
    expect(() => applyProfile(getProfile('llmgateway'), [])).toThrow(/no API key/)
  })

  test('shared flag writes settings.json', () => {
    const a = proj('a')
    addTargets([a])
    applyProfile(getProfile('local'), resolveTargets(['a']), { shared: true })
    expect(existsSync(projectSettingsPath(a, true))).toBe(true)
    expect(existsSync(projectSettingsPath(a, false))).toBe(false)
  })
})

describe('testConnection', () => {
  test('success, 401 and network error', async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        if (req.headers.get('authorization') !== 'Bearer good') return new Response('no', { status: 401 })
        return Response.json({ data: [{ id: 'm1' }, { id: 'm2' }] })
      },
    })
    const base = `http://127.0.0.1:${server.port}`
    const ok = await testConnection(base, 'good')
    expect(ok.success).toBe(true)
    expect(ok.modelCount).toBe(2)
    const bad = await testConnection(`${base}/v1`, 'bad')
    expect(bad).toMatchObject({ success: false, status: 401, error: 'Invalid API Key (401)' })
    server.stop(true)
    const down = await testConnection('http://127.0.0.1:1', 'x', 2000)
    expect(down.success).toBe(false)
    expect(down.error).toMatch(/Network error|Timed out/)
  })
})
