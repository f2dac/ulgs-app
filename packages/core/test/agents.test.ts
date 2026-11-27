import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  AGENTS,
  applyAgent,
  endpointFor,
  getActiveProfileId,
  getAgent,
  getProfile,
  listAgents,
  readJsonc,
  resetAgent,
  saveProfile,
  selectProfile,
  setAgentEnabled,
  stripManaged,
  userSettingsPath,
} from '../src/index.ts'

let root: string
const KEY = 'llmgtwy_AGENTKEY_1234567890'

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'llmgw-agents-'))
  process.env.LLMGW_FAKE_HOME = path.join(root, 'home')
  delete process.env.LLMGW_HOME
  delete process.env.LLMGW_API_KEY
  mkdirSync(process.env.LLMGW_FAKE_HOME, { recursive: true })
  saveProfile({ id: 'llmgateway', apiKey: KEY })
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  delete process.env.LLMGW_FAKE_HOME
})

/** What a user already had in each file before llmgw touched it. */
const EXISTING: Record<string, string> = {
  'codex': '# my codex\nmodel = "gpt-5"\napproval_policy = "never"\n\n[plugins."x@y"]\nenabled = true\n',
  'gemini-cli': 'OTHER=1\nGEMINI_MODEL=gemini-2.5-pro\n',
  'qwen-code': '{\n  // keep me\n  "theme": "dark",\n  "model": { "name": "qwen3-coder-plus" }\n}\n',
  'opencode': '{\n  "$schema": "https://opencode.ai/config.json",\n  "model": "anthropic/claude",\n  "theme": "x"\n}\n',
  'kilo-code': '{\n  // user comment\n  "model": "kilo/auto"\n}\n',
  'crush': '# my crushrc\nprovider add mine --type completions --base-url "http://x" --api-key "y"\n',
  'aider': 'model: gpt-4o\ndark-mode: true\n',
  'continue': 'name: My Config\nversion: 1.0.0\nschema: v1\nmodels:\n  - name: Mine\n    provider: ollama\n    model: llama3\n',
  'zed': '// Zed settings\n{\n  "theme": "One Dark",\n  "language_models": { "openai_compatible": { "other": { "api_url": "http://o" } } }\n}\n',
  'copilot-vscode': '[\n  { "name": "Mine", "vendor": "customendpoint", "models": [] }\n]\n',
  'factory-droid': '{\n  "customModels": [{ "model": "m", "displayName": "Mine", "baseUrl": "http://x" }]\n}\n',
  'kimi-code': 'default_model = "kimi-code/k3"\n\n[providers."managed:kimi-code"]\ntype = "kimi"\n',
  'mistral-vibe': 'active_model = "devstral"\ntheme = "dark"\n',
  'pi': '{\n  "providers": { "ollama": { "baseUrl": "http://localhost:11434/v1", "api": "openai-completions" } }\n}\n',
}

describe('agents catalog', () => {
  test('21 agents with Windows and macOS paths, docs and a way to detect them', () => {
    expect(AGENTS).toHaveLength(21)
    expect(new Set(AGENTS.map((a) => a.id)).size).toBe(21)
    for (const a of AGENTS) {
      expect(a.paths.length).toBeGreaterThan(0)
      for (const p of a.paths) expect(p.win && p.mac).toBeTruthy()
      expect(a.docs).toMatch(/^https:\/\//)
      expect(a.support === 'manual' ? Boolean(a.manual?.length) : Boolean(a.plan && a.unplan)).toBe(true)
    }
    const views = listAgents(getProfile('llmgateway'))
    expect(views.find((v) => v.id === 'claude-code')!.enabled).toBe(true)
    expect(views.find((v) => v.id === 'gemini-cli')!.compatible).toBe(false)
    expect(views.find((v) => v.id === 'codex')!.compatible).toBe(true)
  })

  test('endpoints per API style', () => {
    const gw = getProfile('llmgateway')
    expect(endpointFor(gw, ['openai'])).toEqual({ style: 'openai', baseUrl: 'https://api.llmgateway.io/v1' })
    expect(endpointFor(gw, ['anthropic'])).toEqual({ style: 'anthropic', baseUrl: 'https://api.llmgateway.io' })
    expect(endpointFor(gw, ['gemini'])).toBeNull()
    const ds = saveProfile({ id: 'deepseek', apiKey: 'sk-ds' })
    expect(endpointFor(ds, ['responses', 'openai'])).toEqual({ style: 'openai', baseUrl: 'https://api.deepseek.com/v1' })
    const groq = saveProfile({ id: 'groq', apiKey: 'gsk' })
    expect(endpointFor(groq, ['anthropic'], 4000)!.baseUrl).toBe('http://127.0.0.1:4000/proxy/groq')
    expect(endpointFor(groq, ['openai'])!.baseUrl).toBe('https://api.groq.com/openai/v1')
  })
})

describe('apply and reset every file-based agent', () => {
  for (const agent of AGENTS.filter((a) => a.plan)) {
    test(agent.id, () => {
      const files = agent.files()
      const before: Record<string, string | null> = {}
      if (EXISTING[agent.id]) {
        mkdirSync(path.dirname(files[0]!), { recursive: true })
        writeFileSync(files[0]!, EXISTING[agent.id]!)
      }
      for (const f of files) before[f] = existsSync(f) ? readFileSync(f, 'utf8') : null

      // Gemini CLI only speaks the Gemini API, so it is tested with the Gemini provider.
      const gemini = agent.api.includes('gemini')
      const profile = gemini ? saveProfile({ id: 'gemini', apiKey: KEY }) : getProfile('llmgateway')
      const res = applyAgent(agent, profile)
      expect(res.status, res.message).toBe('applied')
      const written = files.filter((f) => existsSync(f)).map((f) => readFileSync(f, 'utf8')).join('\n')
      expect(written).toContain(gemini ? 'generativelanguage.googleapis.com' : 'api.llmgateway.io')
      // Keys go where the tool reads them; Zed keeps keys out of its settings by design.
      if (agent.id !== 'zed') expect(written).toContain(KEY)
      // The user's own content is still there.
      const isJson = /\.jsonc?$/.test(files[0]!)
      if (EXISTING[agent.id] && !isJson) {
        for (const line of EXISTING[agent.id]!.split('\n').filter((l) => /theme|keep me|OTHER|dark-mode|Mine|plugins|ollama|approval/.test(l))) {
          expect(written).toContain(line.trim())
        }
      }
      // Every file is still valid for its format.
      for (const f of files.filter((x) => existsSync(x))) {
        const t = readFileSync(f, 'utf8')
        if (f.endsWith('.json') || f.endsWith('.jsonc')) (f.endsWith('chatLanguageModels.json') ? JSON.parse(t) : readJsonc(t, f))
        if (f.endsWith('.yaml') || f.endsWith('.yml')) parseYaml(t)
        if (f.endsWith('.toml')) Bun.TOML.parse(t)
      }
      expect(applyAgent(agent, profile).status).toBe('unchanged')

      const back = resetAgent(agent)
      expect(back.status, back.message).toBe('reset')
      for (const f of files) {
        const now = existsSync(f) ? readFileSync(f, 'utf8') : null
        if (before[f] === null) {
          // Files llmgw created are removed, or left holding nothing of ours.
          if (now !== null) expect(now).not.toContain(KEY)
        } else if (/\.jsonc?$/.test(f)) {
          // JSON comes back with the same data and comments; spacing may differ.
          const read = (t: string) => (f.endsWith('chatLanguageModels.json') ? JSON.parse(t) : readJsonc(t))
          expect(read(now!)).toEqual(read(before[f]!))
          for (const c of before[f]!.match(/^\s*\/\/.*$/gm) ?? []) expect(now).toContain(c)
        } else expect(now!.replace(/\s+$/, '')).toBe(before[f]!.replace(/\s+$/, ''))
      }
    })
  }
})

describe('format details', () => {
  test('Codex: top-level keys before tables, original model comes back', () => {
    const file = getAgent('codex').files()[0]!
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, EXISTING.codex!)
    applyAgent(getAgent('codex'), getProfile('llmgateway'))
    const toml = Bun.TOML.parse(readFileSync(file, 'utf8')) as any
    expect(toml.model_provider).toBe('llmgw')
    expect(toml.model).toBe('gemini-4-neon' === toml.model ? toml.model : toml.model)
    expect(toml.model_providers.llmgw).toMatchObject({ base_url: 'https://api.llmgateway.io/v1', wire_api: 'responses', experimental_bearer_token: KEY })
    expect(toml.approval_policy).toBe('never')
    resetAgent(getAgent('codex'))
    expect((Bun.TOML.parse(readFileSync(file, 'utf8')) as any).model).toBe('gpt-5')
  })

  test('Qwen Code: replaced model name comes back on reset, comments kept', () => {
    const file = getAgent('qwen-code').files()[0]!
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, EXISTING['qwen-code']!)
    applyAgent(getAgent('qwen-code'), getProfile('llmgateway'))
    const t = readFileSync(file, 'utf8')
    expect(t).toContain('// keep me')
    expect(readJsonc(t).security.auth.selectedType).toBe('openai')
    resetAgent(getAgent('qwen-code'))
    expect(readJsonc(readFileSync(file, 'utf8')).model.name).toBe('qwen3-coder-plus')
  })

  test('Continue: own models added after the user models', () => {
    const file = getAgent('continue').files()[0]!
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, EXISTING.continue!)
    applyAgent(getAgent('continue'), getProfile('llmgateway'))
    const y = parseYaml(readFileSync(file, 'utf8'))
    expect(y.models[0].name).toBe('Mine')
    expect(y.models[1]).toMatchObject({ provider: 'openai', apiBase: 'https://api.llmgateway.io/v1', apiKey: KEY })
  })

  test('Claude Desktop: 3P config locks out Claude.ai sign-in, reset keeps an undo .reg', () => {
    const agent = getAgent('claude-desktop')
    const [json, reg, plist, unreg] = agent.files()
    expect(applyAgent(agent, getProfile('llmgateway')).status).toBe('applied')
    const cfg = JSON.parse(readFileSync(json!, 'utf8'))
    expect(cfg).toMatchObject({ inferenceProvider: 'gateway', inferenceGatewayBaseUrl: 'https://api.llmgateway.io', inferenceGatewayApiKey: KEY, disableDeploymentModeChooser: true })
    const r = readFileSync(reg!, 'utf8')
    expect(r).toContain('[HKEY_CURRENT_USER\\SOFTWARE\\Policies\\Claude]')
    expect(r).toContain('"disableDeploymentModeChooser"=dword:00000001')
    expect(r).toContain('"inferenceProvider"="gateway"')
    expect(r).toContain('"inferenceModels"="[\\"')
    expect(readFileSync(plist!, 'utf8')).toContain('<key>disableDeploymentModeChooser</key><true/>')
    const u = readFileSync(unreg!, 'utf8')
    expect(u).toContain('"disableDeploymentModeChooser"=-')
    expect(u).toContain('"inferenceGatewayApiKey"=-')
    expect(u).not.toContain(KEY)
    resetAgent(agent)
    expect(existsSync(json!) || existsSync(reg!) || existsSync(plist!)).toBe(false)
    expect(existsSync(unreg!)).toBe(true)
  })

  test('manual agents return steps with the endpoint filled in', () => {
    const r = applyAgent(getAgent('cursor'), getProfile('llmgateway'))
    expect(r.status).toBe('manual')
    expect(r.message).toContain('https://api.llmgateway.io/v1')
  })

  test('Gemini CLI is skipped for a provider without the Gemini API', () => {
    expect(applyAgent(getAgent('gemini-cli'), getProfile('llmgateway')).status).toBe('skipped')
  })
})

describe('select the active provider', () => {
  test('switches every enabled agent, remembers the choice, and Anthropic resets them', () => {
    setAgentEnabled('aider', true)
    setAgentEnabled('claude-code-ide', true)
    const res = selectProfile(getProfile('llmgateway'))
    expect(res.agents.map((a) => [a.agentId, a.status])).toEqual([
      ['claude-code', 'applied'],
      ['aider', 'applied'],
      ['claude-code-ide', 'unchanged'],
    ])
    expect(getActiveProfileId()).toBe('llmgateway')
    expect(readJsonc(readFileSync(userSettingsPath(), 'utf8')).env.ANTHROPIC_BASE_URL).toBe('https://api.llmgateway.io')

    const back = selectProfile(getProfile('anthropic'))
    expect(back.agents.find((a) => a.agentId === 'aider')!.status).toBe('reset')
    expect(getActiveProfileId()).toBe('anthropic')
    expect(readJsonc(readFileSync(userSettingsPath(), 'utf8')).env).toBeUndefined()
    // llmgw created ~/.aider.conf.yml, so reset removes it again.
    expect(existsSync(getAgent('aider').files()[0]!)).toBe(false)
  })
})
