// Coding agents and agent harnesses llmgw can point at the active provider.
// Config locations and keys come from each tool's own docs (links in `docs`), checked 2026-11-26.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  commentOutKeys,
  isMap,
  isSeq,
  jsonGet,
  jsonSet,
  readJsonc,
  stripManaged,
  tomlString,
  withBlocks,
  yamlEdit,
} from './fileedit.ts'
import { home, stateDir, userSettingsPath } from './paths.ts'
import { resolveApiKey } from './profiles.ts'
import { getProvider } from './providers.ts'
import { mergeSettings, type SettingsPatch } from './settings.ts'
import { readState, writeState } from './store.ts'
import { DEFAULT_PORT, MANAGED_ENV, profilePatch, proxyBaseUrl } from './switch.ts'
import type { Profile, ProviderDef } from './types.ts'

export type ApiStyle = 'anthropic' | 'openai' | 'responses' | 'gemini'
/** auto: llmgw writes the config. partial: llmgw writes it but one step stays in the app (key in a keychain, a prompt). manual: steps only. */
export type AgentSupport = 'auto' | 'partial' | 'manual'
export type AgentKind = 'cli' | 'ide-extension' | 'editor'

export interface Endpoint {
  style: ApiStyle
  /** Anthropic: root without /v1. OpenAI / Responses: up to and including /v1 (or the provider's own path). */
  baseUrl: string
}

export interface AgentContext {
  profile: Profile
  provider: ProviderDef
  key: string
  endpoint: Endpoint
  model: string
  small: string
  models: string[]
  port: number
}

/** One file change. `transform` gets the current text (null when missing) and returns the new text (null deletes). */
export interface AgentEdit {
  file: string
  transform?: (old: string | null) => string | null
  /** JSON values llmgw overrides; the previous values come back on reset. */
  set?: { path: (string | number)[]; value: unknown }[]
  /** On reset: put back the values recorded by `set`. */
  restore?: boolean
}

export interface AgentDef {
  id: string
  name: string
  vendor: string
  kind: AgentKind
  support: AgentSupport
  /** API styles the agent can speak, most preferred first. */
  api: ApiStyle[]
  /** Shown in the app. Windows and macOS spellings, ~ is the home folder. */
  paths: { win: string; mac: string }[]
  docs: string
  /** Short note for the app (Thai). */
  note?: string
  /** Manual steps for agents llmgw cannot configure by file (Thai). */
  manual?: string[]
  files(): string[]
  detect(): string | null
  plan?(ctx: AgentContext): AgentEdit[]
  unplan?(): AgentEdit[]
}

// ---------- paths ----------

const fake = () => Boolean(process.env.LLMGW_FAKE_HOME)
const H = (...p: string[]) => path.join(home(), ...p)
const envDir = (name: string, fallback: string) => (!fake() && process.env[name]) || fallback
const appData = () => (!fake() && process.env.APPDATA) || H('AppData', 'Roaming')
const macSupport = (...p: string[]) => H('Library', 'Application Support', ...p)
const win = process.platform === 'win32'
const mac = process.platform === 'darwin'
const xdgConfig = (...p: string[]) => path.join(envDir('XDG_CONFIG_HOME', H('.config')), ...p)
/** VS Code's user folder (settings.json, chatLanguageModels.json). */
const vscodeUser = (...p: string[]) =>
  win ? path.join(appData(), 'Code', 'User', ...p) : mac ? macSupport('Code', 'User', ...p) : xdgConfig('Code', 'User', ...p)

function which(exe: string): string | null {
  if (fake()) return null
  try {
    return typeof Bun !== 'undefined' ? Bun.which(exe) : null
  } catch {
    return null
  }
}
function hasExtension(prefixes: string[]): string | null {
  for (const root of [H('.vscode', 'extensions'), H('.cursor', 'extensions'), H('.windsurf', 'extensions'), H('.vscode-insiders', 'extensions')]) {
    if (!existsSync(root)) continue
    const hit = readdirSync(root).find((d) => prefixes.some((p) => d.toLowerCase().startsWith(p.toLowerCase())))
    if (hit) return path.join(root, hit)
  }
  return null
}
const detectBy = (exes: string[], dirs: () => string[]) => (): string | null => {
  for (const e of exes) {
    const w = which(e)
    if (w) return w
  }
  for (const d of dirs()) if (existsSync(d)) return d
  return null
}

// ---------- endpoints ----------

function swapHost(known: string, custom: string, defaultBase: string): string {
  try {
    const c = new URL(custom)
    if (c.host === new URL(defaultBase).host) return known
    const k = new URL(known)
    k.protocol = c.protocol
    k.host = c.host
    return k.toString().replace(/\/$/, '')
  } catch {
    return known
  }
}

const stripSlash = (s: string) => s.trim().replace(/\/+$/, '')

/** The endpoint an agent should use for a profile, in the first style both sides support. */
export function endpointFor(profile: Profile, styles: ApiStyle[], port = DEFAULT_PORT): Endpoint | null {
  const p = getProvider(profile.provider)
  if (p.transport === 'default') return null
  const openai = p.transport === 'proxy' ? stripSlash(profile.baseUrl) : p.openaiBaseUrl ? swapHost(p.openaiBaseUrl, profile.baseUrl, p.defaultBaseUrl) : null
  for (const style of styles) {
    if (style === 'anthropic') {
      if (p.transport === 'anthropic-native') return { style, baseUrl: stripSlash(profile.baseUrl) }
      return { style, baseUrl: proxyBaseUrl(profile.id, port) }
    }
    if (style === 'openai' && openai) return { style, baseUrl: openai }
    if (style === 'responses' && openai && p.responsesApi) return { style, baseUrl: openai }
    if (style === 'gemini' && p.geminiBaseUrl) return { style, baseUrl: p.geminiBaseUrl }
  }
  return null
}

const withV1 = (u: string) => (/\/v\d+$/.test(u) ? u : `${u}/v1`)

export function mainModels(profile: Profile): { model: string; small: string; models: string[] } {
  const p = getProvider(profile.provider)
  const pool = [...profile.availableModels, ...(p.suggestedModels ?? [])]
  const model = profile.models.opus ?? profile.models.sonnet ?? pool[0] ?? ''
  const small = profile.models.haiku ?? profile.models.smallFast ?? model
  const models = [...new Set([model, small, ...Object.values(profile.models).filter(Boolean), ...profile.availableModels])].filter(Boolean) as string[]
  return { model, small, models }
}

// ---------- the catalog ----------

const ID = 'llmgw'
const label = (ctx: AgentContext) => `LLM Gateway Switcher · ${ctx.profile.name}`

function claudeCodeEdits(ctx: AgentContext | null): AgentEdit[] {
  const patch: SettingsPatch = ctx
    ? profilePatch(ctx.profile, ctx.port)
    : { env: Object.fromEntries(MANAGED_ENV.map((k) => [k, null])), availableModels: null }
  return [
    {
      file: userSettingsPath(),
      transform: (old) => {
        const data = readJsonc(old, userSettingsPath())
        const next = mergeSettings(data, patch)
        if (old === null && !Object.keys(next).length) return null
        return JSON.stringify(data) === JSON.stringify(next) && old !== null ? old : `${JSON.stringify(next, null, 2)}\n`
      },
    },
  ]
}

export const AGENTS: AgentDef[] = [
  {
    id: 'claude-code',
    name: 'Claude Code (CLI)',
    vendor: 'Anthropic',
    kind: 'cli',
    support: 'auto',
    api: ['anthropic'],
    paths: [{ win: '%USERPROFILE%\\.claude\\settings.json', mac: '~/.claude/settings.json' }],
    docs: 'https://code.claude.com/docs/en/settings',
    note: 'ใช้ env ใน settings.json ระดับผู้ใช้ โฟลเดอร์โปรเจกต์ตั้งแยกได้ที่หน้า Targets',
    files: () => [userSettingsPath()],
    detect: detectBy(['claude'], () => [H('.claude'), H('.local', 'bin', win ? 'claude.exe' : 'claude')]),
    plan: (ctx) => claudeCodeEdits(ctx),
    unplan: () => claudeCodeEdits(null),
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop (third-party inference)',
    vendor: 'Anthropic',
    kind: 'editor',
    support: 'partial',
    api: ['anthropic'],
    paths: [
      { win: '%USERPROFILE%\\.llmgw\\claude-desktop\\llmgw.json (+ .reg)', mac: '~/.llmgw/claude-desktop/llmgw.json (+ .mobileconfig)' },
      { win: '%LOCALAPPDATA%\\Claude-3p\\configLibrary\\', mac: '~/Library/Application Support/Claude-3p/configLibrary/' },
    ],
    docs: 'https://claude.com/docs/third-party/claude-desktop/gateway',
    note: 'Claude Desktop ใช้โมเดลของคุณได้เฉพาะโหมด third-party (3P) เท่านั้น ถ้าล็อกอินบัญชี Claude.ai แอปจะใช้โควตาของบัญชีนั้น (บัญชีฟรีจะเจอข้อความ "out of free messages") llmgw ตั้ง disableDeploymentModeChooser ให้แอปเปิดในโหมด 3P เสมอ ขั้นตอน: Windows ดับเบิลคลิก llmgw.reg (ยืนยัน UAC) / macOS ติดตั้ง llmgw.mobileconfig แล้วปิด Claude Desktop ให้สนิทและเปิดใหม่ ถ้ายังเห็นหน้าแชท Claude.ai ให้ Log out ก่อน ห้ามล็อกอิน Claude.ai ในหน้า sign-in ตรวจผลได้ที่ Help → Troubleshooting → Generate Diagnostic Report (deployment-mode.txt) ปุ่ม Reset ลบไฟล์แต่ค่าที่นำเข้าแล้วต้องลบด้วย llmgw-remove.reg / ลบโปรไฟล์ใน System Settings',
    files: () => claudeDesktopFiles(),
    detect: () => detectClaudeDesktop(),
    plan: (ctx) => {
      const cfg: Record<string, unknown> = {
        inferenceProvider: 'gateway',
        inferenceGatewayBaseUrl: ctx.endpoint.baseUrl.replace(/\/v1$/, ''),
        inferenceGatewayApiKey: ctx.key,
        inferenceGatewayAuthScheme: 'bearer',
        inferenceModels: ctx.models.slice(0, 8),
        // Without this the sign-in screen offers Claude.ai sign-in, and a signed-in account ignores this config and uses its own plan limits.
        disableDeploymentModeChooser: true,
      }
      const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))
      const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const [json, reg, mobile, unreg] = claudeDesktopFiles()
      return [
        { file: json!, transform: () => `${JSON.stringify(cfg, null, 2)}\n` },
        {
          file: reg!,
          transform: () =>
            // Booleans as REG_DWORD, everything else REG_SZ: the app ignores REG_QWORD / REG_MULTI_SZ / REG_BINARY.
            ['Windows Registry Editor Version 5.00', '', `[${CLAUDE_POLICY_KEY}]`, ...Object.entries(cfg).map(([k, v]) => `"${k}"=${typeof v === 'boolean' ? `dword:0000000${v ? 1 : 0}` : JSON.stringify(str(v))}`), ''].join('\r\n'),
        },
        {
          file: unreg!,
          transform: () => ['Windows Registry Editor Version 5.00', '', `[${CLAUDE_POLICY_KEY}]`, ...Object.keys(cfg).map((k) => `"${k}"=-`), ''].join('\r\n'),
        },
        {
          file: mobile!,
          transform: () =>
            `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.anthropic.claudefordesktop</string>
<key>PayloadIdentifier</key><string>io.llmgw.claudedesktop.settings</string>
<key>PayloadUUID</key><string>6B1E3C2A-9D4F-4C55-8E1A-2F0B7C9D4A11</string>
<key>PayloadVersion</key><integer>1</integer>
${Object.entries(cfg).map(([k, v]) => `<key>${k}</key>${typeof v === 'boolean' ? `<${v}/>` : `<string>${xml(str(v))}</string>`}`).join('\n')}
</dict></array>
<key>PayloadDisplayName</key><string>${xml(label(ctx))}</string>
<key>PayloadIdentifier</key><string>io.llmgw.claudedesktop</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadUUID</key><string>0F6C7D2E-3B8A-4E19-9C5D-7A2B1E4F8C33</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`,
        },
      ]
    },
    // Keep llmgw-remove.reg on reset: imported policy values stay in the registry until it is run.
    unplan: () => claudeDesktopFiles().slice(0, 3).map((file) => ({ file, transform: () => null })),
  },
  {
    id: 'claude-code-ide',
    name: 'Claude Code for VS Code / JetBrains',
    vendor: 'Anthropic',
    kind: 'ide-extension',
    support: 'auto',
    api: ['anthropic'],
    paths: [{ win: '%USERPROFILE%\\.claude\\settings.json', mac: '~/.claude/settings.json' }],
    docs: 'https://code.claude.com/docs/en/vs-code',
    note: 'ส่วนขยายอ่านไฟล์เดียวกับ Claude Code CLI',
    files: () => [userSettingsPath()],
    detect: () => hasExtension(['anthropic.claude-code-']),
    plan: (ctx) => claudeCodeEdits(ctx),
    unplan: () => claudeCodeEdits(null),
  },
  {
    id: 'codex',
    name: 'Codex CLI / Codex app',
    vendor: 'OpenAI',
    kind: 'cli',
    support: 'auto',
    api: ['responses'],
    paths: [{ win: '%USERPROFILE%\\.codex\\config.toml', mac: '~/.codex/config.toml' }],
    docs: 'https://learn.chatgpt.com/docs/config-file/config-reference',
    note: 'Codex ใช้ได้เฉพาะ OpenAI Responses API (LLMGateway และ OpenAI รองรับ)',
    files: () => [path.join(envDir('CODEX_HOME', H('.codex')), 'config.toml')],
    detect: detectBy(['codex'], () => [envDir('CODEX_HOME', H('.codex'))]),
    plan: (ctx) => {
      const file = path.join(envDir('CODEX_HOME', H('.codex')), 'config.toml')
      return [
        {
          file,
          transform: (old) =>
            withBlocks(
              commentOutKeys(stripManaged(old), ['model', 'model_provider'], { topOnly: true }),
              [`model = ${tomlString(ctx.model)}`, `model_provider = "${ID}"`],
              [
                `[model_providers.${ID}]`,
                `name = ${tomlString(label(ctx))}`,
                `base_url = ${tomlString(withV1(ctx.endpoint.baseUrl))}`,
                `wire_api = "responses"`,
                `experimental_bearer_token = ${tomlString(ctx.key)}`,
              ],
            ),
        },
      ]
    },
    unplan: () => [{ file: path.join(envDir('CODEX_HOME', H('.codex')), 'config.toml'), transform: (old) => (old === null ? null : stripManaged(old) || null) }],
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    vendor: 'Google',
    kind: 'cli',
    support: 'auto',
    api: ['gemini'],
    paths: [{ win: '%USERPROFILE%\\.gemini\\.env', mac: '~/.gemini/.env' }],
    docs: 'https://geminicli.com/docs/reference/configuration',
    note: 'พูดได้เฉพาะ Gemini API จึงใช้ได้กับ provider Gemini เท่านั้น',
    files: () => [H('.gemini', '.env')],
    detect: detectBy(['gemini'], () => [H('.gemini', 'settings.json')]),
    plan: (ctx) => [
      {
        file: H('.gemini', '.env'),
        transform: (old) =>
          withBlocks(
            commentOutKeys(stripManaged(old), ['GEMINI_API_KEY', 'GOOGLE_GEMINI_BASE_URL', 'GEMINI_MODEL']),
            null,
            [`GEMINI_API_KEY=${ctx.key}`, `GOOGLE_GEMINI_BASE_URL=${ctx.endpoint.baseUrl}`, `GEMINI_MODEL=${ctx.model}`],
          ),
      },
    ],
    unplan: () => [{ file: H('.gemini', '.env'), transform: (old) => (old === null ? null : stripManaged(old) || null) }],
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    vendor: 'Alibaba Qwen',
    kind: 'cli',
    support: 'auto',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%USERPROFILE%\\.qwen\\settings.json', mac: '~/.qwen/settings.json' }],
    docs: 'https://qwenlm.github.io/qwen-code-docs/en/users/configuration/model-providers/',
    files: () => [H('.qwen', 'settings.json')],
    detect: detectBy(['qwen'], () => [H('.qwen')]),
    plan: (ctx) => {
      const file = H('.qwen', 'settings.json')
      const proto = ctx.endpoint.style === 'anthropic' ? 'anthropic' : 'openai'
      const envKey = 'LLMGW_QWEN_API_KEY'
      return [
        {
          file,
          transform: (old) => {
            const data = readJsonc(old, file)
            let text = old ?? '{}'
            for (const p of ['openai', 'anthropic']) {
              const list = ((data.modelProviders?.[p] as any[]) ?? []).filter((m) => m?.envKey !== envKey)
              text = jsonSet(text, ['modelProviders', p], p === proto ? [...list, ...ctx.models.slice(0, 8).map((m) => ({ id: m, name: `${m} (llmgw)`, envKey, baseUrl: ctx.endpoint.baseUrl }))] : list.length ? list : undefined)
            }
            return jsonSet(text, ['env', envKey], ctx.key)
          },
          set: [
            { path: ['security', 'auth', 'selectedType'], value: proto },
            { path: ['model', 'name'], value: ctx.model },
          ],
        },
      ]
    },
    unplan: () => {
      const file = H('.qwen', 'settings.json')
      return [
        {
          file,
          restore: true,
          transform: (old) => {
            if (old === null) return null
            const data = readJsonc(old, file)
            let text = old
            for (const p of ['openai', 'anthropic']) {
              if (!data.modelProviders?.[p]) continue
              const list = (data.modelProviders[p] as any[]).filter((m) => m?.envKey !== 'LLMGW_QWEN_API_KEY')
              text = jsonSet(text, ['modelProviders', p], list.length ? list : undefined)
            }
            return jsonSet(text, ['env', 'LLMGW_QWEN_API_KEY'], undefined)
          },
        },
      ]
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'SST / Anomaly',
    kind: 'cli',
    support: 'auto',
    api: ['openai'],
    paths: [{ win: '%USERPROFILE%\\.config\\opencode\\opencode.json', mac: '~/.config/opencode/opencode.json' }],
    docs: 'https://opencode.ai/docs/providers/',
    files: () => [xdgConfig('opencode', 'opencode.json')],
    detect: detectBy(['opencode'], () => [xdgConfig('opencode')]),
    plan: (ctx) => [
      {
        file: xdgConfig('opencode', 'opencode.json'),
        transform: (old) =>
          jsonSet(old, ['providers', ID], {
            name: label(ctx),
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: ctx.endpoint.baseUrl, apiKey: ctx.key },
            models: Object.fromEntries(ctx.models.map((m) => [m, { name: m }])),
          }),
        set: [{ path: ['model'], value: `${ID}/${ctx.model}` }],
      },
    ],
    unplan: () => [{ file: xdgConfig('opencode', 'opencode.json'), restore: true, transform: (old) => (old === null ? null : jsonSet(old, ['providers', ID], undefined)) }],
  },
  {
    id: 'kilo-code',
    name: 'Kilo Code (CLI + VS Code)',
    vendor: 'Kilo',
    kind: 'cli',
    support: 'auto',
    api: ['openai'],
    paths: [{ win: '%USERPROFILE%\\.config\\kilo\\kilo.jsonc', mac: '~/.config/kilo/kilo.jsonc' }],
    docs: 'https://kilo.ai/docs/code-with-ai/agents/custom-models',
    files: () => [kiloFile()],
    detect: () => detectBy(['kilo'], () => [H('.config', 'kilo')])() ?? hasExtension(['kilocode.kilo-code-']),
    plan: (ctx) => [
      {
        file: kiloFile(),
        transform: (old) =>
          jsonSet(old, ['provider', ID], {
            npm: '@ai-sdk/openai-compatible',
            name: label(ctx),
            options: { baseURL: ctx.endpoint.baseUrl, apiKey: ctx.key },
            models: Object.fromEntries(ctx.models.map((m) => [m, { name: m, tool_call: true }])),
          }),
        set: [{ path: ['model'], value: `${ID}/${ctx.model}` }],
      },
    ],
    unplan: () => [{ file: kiloFile(), restore: true, transform: (old) => (old === null ? null : jsonSet(old, ['provider', ID], undefined)) }],
  },
  {
    id: 'crush',
    name: 'Crush',
    vendor: 'Charm',
    kind: 'cli',
    support: 'auto',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%USERPROFILE%\\.config\\crush\\crushrc', mac: '~/.config/crush/crushrc' }],
    docs: 'https://github.com/charmbracelet/crush/blob/main/docs/config',
    files: () => [xdgConfig('crush', 'crushrc')],
    detect: detectBy(['crush'], () => [xdgConfig('crush')]),
    plan: (ctx) => [
      {
        file: xdgConfig('crush', 'crushrc'),
        transform: (old) => {
          const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
          return withBlocks(stripManaged(old), null, [
            `provider add ${ID} --name ${q(label(ctx))} --type ${ctx.endpoint.style === 'anthropic' ? 'messages' : 'completions'} --base-url ${q(ctx.endpoint.style === 'anthropic' ? ctx.endpoint.baseUrl : ctx.endpoint.baseUrl)} --api-key ${q(ctx.key)}`,
            ...ctx.models.map((m) => `model add ${ID}/${m} --name ${q(m)} --context-window 131072`),
            `model large ${ID}/${ctx.model}`,
          ])
        },
      },
    ],
    unplan: () => [{ file: xdgConfig('crush', 'crushrc'), transform: (old) => (old === null ? null : stripManaged(old) || null) }],
  },
  {
    id: 'aider',
    name: 'Aider',
    vendor: 'Aider',
    kind: 'cli',
    support: 'auto',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%USERPROFILE%\\.aider.conf.yml', mac: '~/.aider.conf.yml' }],
    docs: 'https://aider.chat/docs/config/aider_conf.html',
    files: () => [H('.aider.conf.yml')],
    detect: detectBy(['aider'], () => [H('.aider.conf.yml')]),
    plan: (ctx) => [
      {
        file: H('.aider.conf.yml'),
        transform: (old) => {
          const keys = ['model', 'weak-model', 'openai-api-base', 'openai-api-key', 'anthropic-api-base', 'anthropic-api-key']
          const base = commentOutKeys(stripManaged(old), keys, { sep: ':' })
          const lines =
            ctx.endpoint.style === 'anthropic'
              ? [`model: anthropic/${ctx.model}`, `weak-model: anthropic/${ctx.small}`, `anthropic-api-base: ${ctx.endpoint.baseUrl}`, `anthropic-api-key: ${ctx.key}`]
              : [`model: openai/${ctx.model}`, `weak-model: openai/${ctx.small}`, `openai-api-base: ${ctx.endpoint.baseUrl}`, `openai-api-key: ${ctx.key}`]
          return withBlocks(base, null, lines)
        },
      },
    ],
    unplan: () => [{ file: H('.aider.conf.yml'), transform: (old) => (old === null ? null : stripManaged(old) || null) }],
  },
  {
    id: 'goose',
    name: 'Goose',
    vendor: 'Block',
    kind: 'cli',
    support: 'partial',
    api: ['openai'],
    paths: [
      { win: '%APPDATA%\\Block\\goose\\config\\custom_providers\\llmgw.json', mac: '~/.config/goose/custom_providers/llmgw.json' },
      { win: '%APPDATA%\\Block\\goose\\config\\config.yaml', mac: '~/.config/goose/config.yaml' },
    ],
    docs: 'https://goose-docs.ai/docs/getting-started/providers',
    note: 'Goose ไม่อ่าน key จาก config.yaml: llmgw เขียน key ลง secrets.yaml ซึ่งใช้เมื่อปิด keyring ถ้าใช้ keyring ให้ใส่ key ครั้งเดียวด้วย goose configure',
    files: () => [path.join(gooseDir(), 'custom_providers', 'llmgw.json'), path.join(gooseDir(), 'config.yaml'), path.join(gooseDir(), 'secrets.yaml')],
    detect: detectBy(['goose'], () => [gooseDir()]),
    plan: (ctx) => [
      {
        file: path.join(gooseDir(), 'custom_providers', 'llmgw.json'),
        transform: () =>
          `${JSON.stringify(
            {
              name: ID,
              engine: 'openai',
              display_name: label(ctx),
              description: 'Managed by LLM Gateway Switcher',
              api_key_env: 'LLMGW_GOOSE_API_KEY',
              base_url: `${ctx.endpoint.baseUrl}/chat/completions`,
              models: ctx.models.map((m) => ({ name: m, context_limit: 131072 })),
              supports_streaming: true,
            },
            null,
            2,
          )}\n`,
      },
      {
        file: path.join(gooseDir(), 'config.yaml'),
        transform: (old) => withBlocks(commentOutKeys(stripManaged(old), ['GOOSE_PROVIDER', 'GOOSE_MODEL', 'active_provider'], { sep: ':' }), null, [`GOOSE_PROVIDER: ${ID}`, `GOOSE_MODEL: ${ctx.model}`]),
      },
      {
        file: path.join(gooseDir(), 'secrets.yaml'),
        transform: (old) => withBlocks(commentOutKeys(stripManaged(old), ['LLMGW_GOOSE_API_KEY'], { sep: ':' }), null, [`LLMGW_GOOSE_API_KEY: ${JSON.stringify(ctx.key)}`]),
      },
    ],
    unplan: () => [
      { file: path.join(gooseDir(), 'custom_providers', 'llmgw.json'), transform: () => null },
      { file: path.join(gooseDir(), 'config.yaml'), transform: (old) => (old === null ? null : stripManaged(old) || null) },
      { file: path.join(gooseDir(), 'secrets.yaml'), transform: (old) => (old === null ? null : stripManaged(old) || null) },
    ],
  },
  {
    id: 'continue',
    name: 'Continue (VS Code / JetBrains / CLI)',
    vendor: 'Continue',
    kind: 'ide-extension',
    support: 'auto',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%USERPROFILE%\\.continue\\config.yaml', mac: '~/.continue/config.yaml' }],
    docs: 'https://docs.continue.dev/reference',
    files: () => [H('.continue', 'config.yaml')],
    detect: () => hasExtension(['continue.continue-']) ?? detectBy(['cn'], () => [H('.continue')])(),
    plan: (ctx) => [
      {
        file: H('.continue', 'config.yaml'),
        transform: (old) =>
          yamlEdit(old ?? 'name: Local Config\nversion: 1.0.0\nschema: v1\n', (doc) => {
            let models = doc.get('models') as any
            if (!isSeq(models)) {
              doc.set('models', doc.createNode([]))
              models = doc.get('models')
            }
            models.items = models.items.filter((it: any) => !(isMap(it) && String(it.get('name') ?? '').endsWith('(llmgw)')))
            for (const m of ctx.models.slice(0, 8)) {
              models.add(
                doc.createNode({
                  name: `${m} (llmgw)`,
                  provider: ctx.endpoint.style === 'anthropic' ? 'anthropic' : 'openai',
                  model: m,
                  apiBase: ctx.endpoint.style === 'anthropic' ? withV1(ctx.endpoint.baseUrl) : ctx.endpoint.baseUrl,
                  apiKey: ctx.key,
                  roles: ['chat', 'edit', 'apply'],
                }),
              )
            }
          }),
      },
    ],
    unplan: () => [
      {
        file: H('.continue', 'config.yaml'),
        transform: (old) =>
          old === null
            ? null
            : yamlEdit(old, (doc) => {
                const models = doc.get('models') as any
                if (isSeq(models)) models.items = models.items.filter((it: any) => !(isMap(it) && String(it.get('name') ?? '').endsWith('(llmgw)')))
              }),
      },
    ],
  },
  {
    id: 'cline',
    name: 'Cline (VS Code + CLI)',
    vendor: 'Cline',
    kind: 'ide-extension',
    support: 'manual',
    api: ['openai'],
    paths: [{ win: '%USERPROFILE%\\.cline\\data\\settings\\providers.json', mac: '~/.cline/data/settings/providers.json' }],
    docs: 'https://docs.cline.bot/provider-config/openai-compatible',
    note: 'Cline เก็บ key ในไฟล์ภายในของตัวเอง llmgw จึงแสดงขั้นตอนแทนการเขียนไฟล์',
    manual: [
      'VS Code: เปิด Cline → Settings → API Provider = "OpenAI Compatible"',
      'Base URL = {openai}',
      'API Key = key ของ {provider}',
      'Model ID = {model}',
      'หรือ CLI: cline auth --provider openai --baseurl {openai} --apikey <key> --modelid {model}',
    ],
    files: () => [H('.cline', 'data', 'settings', 'providers.json')],
    detect: () => hasExtension(['saoudrizwan.claude-dev-']) ?? detectBy(['cline'], () => [H('.cline')])(),
  },
  {
    id: 'zed',
    name: 'Zed',
    vendor: 'Zed Industries',
    kind: 'editor',
    support: 'partial',
    api: ['openai'],
    paths: [{ win: '%APPDATA%\\Zed\\settings.json', mac: '~/.config/zed/settings.json' }],
    docs: 'https://zed.dev/docs/ai/use-api-access',
    note: 'Zed ไม่เก็บ key ในไฟล์: ใส่ key ครั้งแรกในหน้า Agent Settings ของ Zed (เก็บใน keychain) หรือตั้ง env LLMGW_API_KEY',
    files: () => [zedFile()],
    detect: detectBy(['zed'], () => [path.dirname(zedFile()), win ? path.join(process.env.LOCALAPPDATA ?? H('AppData', 'Local'), 'Programs', 'Zed') : '/Applications/Zed.app']),
    plan: (ctx) => [
      {
        file: zedFile(),
        transform: (old) =>
          jsonSet(old, ['language_models', 'openai_compatible', ID], {
            api_url: ctx.endpoint.baseUrl,
            available_models: ctx.models.map((m) => ({ name: m, display_name: `${m} (llmgw)`, max_tokens: 131072 })),
          }),
      },
    ],
    unplan: () => [{ file: zedFile(), transform: (old) => (old === null ? null : jsonSet(old, ['language_models', 'openai_compatible', ID], undefined)) }],
  },
  {
    id: 'copilot-vscode',
    name: 'GitHub Copilot Chat (VS Code)',
    vendor: 'GitHub / Microsoft',
    kind: 'ide-extension',
    support: 'partial',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%APPDATA%\\Code\\User\\chatLanguageModels.json', mac: '~/Library/Application Support/Code/User/chatLanguageModels.json' }],
    docs: 'https://code.visualstudio.com/docs/copilot/customization/language-models',
    note: 'เพิ่ม Custom Endpoint ให้ Copilot Chat หลังสลับให้เลือก model ในตัวเลือก model ของ Chat',
    files: () => [vscodeUser('chatLanguageModels.json')],
    detect: () => hasExtension(['github.copilot-chat-']),
    plan: (ctx) => [
      {
        file: vscodeUser('chatLanguageModels.json'),
        transform: (old) => {
          const list = parseArray(old).filter((x) => x?.name !== label({ ...ctx }) && !String(x?.name ?? '').startsWith('LLM Gateway Switcher'))
          const anthropic = ctx.endpoint.style === 'anthropic'
          list.push({
            name: label(ctx),
            vendor: 'customendpoint',
            apiKey: ctx.key,
            apiType: anthropic ? 'messages' : 'chat-completions',
            models: ctx.models.slice(0, 8).map((m) => ({
              id: m,
              name: `${m} (llmgw)`,
              url: anthropic ? `${withV1(ctx.endpoint.baseUrl)}/messages` : `${ctx.endpoint.baseUrl}/chat/completions`,
              toolCalling: true,
              vision: false,
              maxInputTokens: 128000,
              maxOutputTokens: 16000,
            })),
          })
          return `${JSON.stringify(list, null, 2)}\n`
        },
      },
    ],
    unplan: () => [
      {
        file: vscodeUser('chatLanguageModels.json'),
        transform: (old) => (old === null ? null : `${JSON.stringify(parseArray(old).filter((x) => !String(x?.name ?? '').startsWith('LLM Gateway Switcher')), null, 2)}\n`),
      },
    ],
  },
  {
    id: 'factory-droid',
    name: 'Factory Droid',
    vendor: 'Factory',
    kind: 'cli',
    support: 'auto',
    api: ['anthropic', 'openai'],
    paths: [{ win: '%USERPROFILE%\\.factory\\settings.json', mac: '~/.factory/settings.json' }],
    docs: 'https://docs.factory.com/model-independence/byok',
    note: 'เพิ่มเป็น Custom Model แล้วเลือกใน droid ด้วย /model',
    files: () => [H('.factory', 'settings.json')],
    detect: detectBy(['droid'], () => [H('.factory')]),
    plan: (ctx) => [
      {
        file: H('.factory', 'settings.json'),
        transform: (old) => {
          const data = readJsonc(old, H('.factory', 'settings.json'))
          const keep = ((data.customModels as any[]) ?? []).filter((m) => !String(m?.displayName ?? '').endsWith('(llmgw)'))
          const anthropic = ctx.endpoint.style === 'anthropic'
          const ours = ctx.models.slice(0, 8).map((m) => ({
            model: m,
            displayName: `${m} (llmgw)`,
            baseUrl: anthropic ? ctx.endpoint.baseUrl : ctx.endpoint.baseUrl,
            apiKey: ctx.key,
            provider: anthropic ? 'anthropic' : 'generic-chat-completion-api',
            maxOutputTokens: 16384,
          }))
          return jsonSet(old, ['customModels'], [...keep, ...ours])
        },
      },
    ],
    unplan: () => [
      {
        file: H('.factory', 'settings.json'),
        transform: (old) => {
          if (old === null) return null
          const data = readJsonc(old)
          if (!Array.isArray(data.customModels)) return old
          return jsonSet(old, ['customModels'], data.customModels.filter((m: any) => !String(m?.displayName ?? '').endsWith('(llmgw)')))
        },
      },
    ],
  },
  {
    id: 'kimi-code',
    name: 'Kimi Code CLI',
    vendor: 'Moonshot AI',
    kind: 'cli',
    support: 'auto',
    api: ['openai', 'anthropic'],
    paths: [{ win: '%USERPROFILE%\\.kimi-code\\config.toml', mac: '~/.kimi-code/config.toml' }],
    docs: 'https://moonshotai.github.io/kimi-code/en/configuration/config-files',
    files: () => [path.join(envDir('KIMI_CODE_HOME', H('.kimi-code')), 'config.toml')],
    detect: detectBy(['kimi'], () => [envDir('KIMI_CODE_HOME', H('.kimi-code'))]),
    plan: (ctx) => [
      {
        file: path.join(envDir('KIMI_CODE_HOME', H('.kimi-code')), 'config.toml'),
        transform: (old) =>
          withBlocks(
            commentOutKeys(stripManaged(old), ['default_model'], { topOnly: true }),
            [`default_model = ${tomlString(`${ID}/${ctx.model}`)}`],
            [
              `[providers."${ID}"]`,
              `type = "${ctx.endpoint.style === 'anthropic' ? 'anthropic' : 'openai'}"`,
              `base_url = ${tomlString(ctx.endpoint.style === 'anthropic' ? ctx.endpoint.baseUrl : ctx.endpoint.baseUrl)}`,
              `api_key = ${tomlString(ctx.key)}`,
              ...ctx.models.flatMap((m) => ['', `[models."${ID}/${m}"]`, `provider = "${ID}"`, `model = ${tomlString(m)}`, 'max_context_size = 131072']),
            ],
          ),
      },
    ],
    unplan: () => [{ file: path.join(envDir('KIMI_CODE_HOME', H('.kimi-code')), 'config.toml'), transform: (old) => (old === null ? null : stripManaged(old) || null) }],
  },
  {
    id: 'mistral-vibe',
    name: 'Mistral Vibe CLI',
    vendor: 'Mistral AI',
    kind: 'cli',
    support: 'auto',
    api: ['openai'],
    paths: [
      { win: '%USERPROFILE%\\.vibe\\config.toml', mac: '~/.vibe/config.toml' },
      { win: '%USERPROFILE%\\.vibe\\.env', mac: '~/.vibe/.env' },
    ],
    docs: 'https://docs.mistral.ai/vibe/code/cli/configuration',
    files: () => [path.join(vibeDir(), 'config.toml'), path.join(vibeDir(), '.env')],
    detect: detectBy(['vibe'], () => [vibeDir()]),
    plan: (ctx) => [
      {
        file: path.join(vibeDir(), 'config.toml'),
        transform: (old) =>
          withBlocks(
            commentOutKeys(stripManaged(old), ['active_model'], { topOnly: true }),
            [`active_model = "llmgw-main"`],
            [
              '[[providers]]',
              `name = "${ID}"`,
              `api_base = ${tomlString(ctx.endpoint.baseUrl)}`,
              'api_key_env_var = "LLMGW_VIBE_API_KEY"',
              'api_style = "openai"',
              'backend = "generic"',
              ...ctx.models.flatMap((m, i) => ['', '[[models]]', `name = ${tomlString(m)}`, `provider = "${ID}"`, `alias = ${tomlString(i === 0 ? 'llmgw-main' : `llmgw-${m}`)}`]),
            ],
          ),
      },
      {
        file: path.join(vibeDir(), '.env'),
        transform: (old) => withBlocks(commentOutKeys(stripManaged(old), ['LLMGW_VIBE_API_KEY']), null, [`LLMGW_VIBE_API_KEY=${ctx.key}`]),
      },
    ],
    unplan: () => [
      { file: path.join(vibeDir(), 'config.toml'), transform: (old) => (old === null ? null : stripManaged(old) || null) },
      { file: path.join(vibeDir(), '.env'), transform: (old) => (old === null ? null : stripManaged(old) || null) },
    ],
  },
  {
    id: 'pi',
    name: 'pi coding agent',
    vendor: 'Earendil (badlogic)',
    kind: 'cli',
    support: 'auto',
    api: ['openai'],
    paths: [{ win: '%USERPROFILE%\\.pi\\agent\\models.json', mac: '~/.pi/agent/models.json' }],
    docs: 'https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/models.md',
    note: 'เลือก model ใน pi ด้วย /model',
    files: () => [path.join(envDir('PI_CODING_AGENT_DIR', H('.pi', 'agent')), 'models.json')],
    detect: detectBy(['pi'], () => [envDir('PI_CODING_AGENT_DIR', H('.pi', 'agent'))]),
    plan: (ctx) => [
      {
        file: path.join(envDir('PI_CODING_AGENT_DIR', H('.pi', 'agent')), 'models.json'),
        transform: (old) => jsonSet(old, ['providers', ID], { baseUrl: ctx.endpoint.baseUrl, api: 'openai-completions', apiKey: ctx.key, models: ctx.models.map((id) => ({ id })) }),
      },
    ],
    unplan: () => [
      { file: path.join(envDir('PI_CODING_AGENT_DIR', H('.pi', 'agent')), 'models.json'), transform: (old) => (old === null ? null : jsonSet(old, ['providers', ID], undefined)) },
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    vendor: 'Anysphere',
    kind: 'editor',
    support: 'manual',
    api: ['openai'],
    paths: [{ win: '%APPDATA%\\Cursor\\User\\globalStorage\\state.vscdb', mac: '~/Library/Application Support/Cursor/User/globalStorage/state.vscdb' }],
    docs: 'https://cursor.com/docs/settings/api-keys',
    note: 'Cursor เก็บ key ในฐานข้อมูลภายใน ตั้งได้จากหน้า Settings เท่านั้น',
    manual: ['Cursor Settings → Models → OpenAI API Key: ใส่ key ของ {provider}', 'เปิด "Override OpenAI Base URL" = {openai}', 'เพิ่ม model ชื่อ {model} แล้วเปิดใช้งาน'],
    files: () => [],
    detect: () => detectBy(['cursor'], () => [win ? path.join(appData(), 'Cursor') : macSupport('Cursor')])(),
  },
  {
    id: 'openhands',
    name: 'OpenHands',
    vendor: 'All Hands AI',
    kind: 'cli',
    support: 'manual',
    api: ['openai'],
    paths: [{ win: 'ตั้งค่าใน OpenHands (Settings → LLM)', mac: 'ตั้งค่าใน OpenHands (Settings → LLM)' }],
    docs: 'https://docs.openhands.dev/openhands/usage/llms/llms',
    note: 'OpenHands CLI รุ่นเก่าเลิกพัฒนาแล้ว ตั้งค่าในหน้า Settings ของ Agent Canvas / OpenHands',
    manual: ['Settings → LLM → Advanced', 'Custom Model = openai/{model}', 'Base URL = {openai}', 'API Key = key ของ {provider}'],
    files: () => [],
    detect: detectBy(['openhands'], () => [H('.openhands')]),
  },
]

function detectClaudeDesktop(): string | null {
  if (!win) {
    for (const d of ['/Applications/Claude.app', H('Applications', 'Claude.app'), macSupport('Claude')]) if (existsSync(d)) return d
    return null
  }
  const local = (!fake() && process.env.LOCALAPPDATA) || H('AppData', 'Local')
  // MSIX / Microsoft Store and winget installs live under Packages\Claude_<publisher id>.
  const pkgs = path.join(local, 'Packages')
  if (existsSync(pkgs)) {
    const hit = readdirSync(pkgs).find((d) => /^Claude_[a-z0-9]+$/i.test(d) || /^AnthropicPBC\.Claude/i.test(d))
    if (hit) return path.join(pkgs, hit)
  }
  for (const d of [path.join(local, 'AnthropicClaude'), path.join(local, 'Claude-3p'), path.join(appData(), 'Claude')]) if (existsSync(d)) return d
  return null
}
function claudeDesktopFiles(): string[] {
  const dir = path.join(stateDir(), 'claude-desktop')
  return ['llmgw.json', 'llmgw.reg', 'llmgw.mobileconfig', 'llmgw-remove.reg'].map((f) => path.join(dir, f))
}
const CLAUDE_POLICY_KEY = 'HKEY_CURRENT_USER\\SOFTWARE\\Policies\\Claude'
function kiloFile(): string {
  const dir = H('.config', 'kilo')
  for (const f of ['kilo.jsonc', 'kilo.json']) if (existsSync(path.join(dir, f))) return path.join(dir, f)
  return path.join(dir, 'kilo.jsonc')
}
function zedFile(): string {
  return win ? path.join(appData(), 'Zed', 'settings.json') : xdgConfig('zed', 'settings.json')
}
function gooseDir(): string {
  const root = !fake() && process.env.GOOSE_PATH_ROOT
  if (root) return path.join(root, 'config')
  return win ? path.join(appData(), 'Block', 'goose', 'config') : xdgConfig('goose')
}
function vibeDir(): string {
  return envDir('VIBE_HOME', H('.vibe'))
}
function parseArray(text: string | null): any[] {
  if (!text?.trim()) return []
  try {
    const v = JSON.parse(text.replace(/^﻿/, ''))
    return Array.isArray(v) ? v : []
  } catch {
    throw new Error('chatLanguageModels.json is not valid JSON, so it was left untouched')
  }
}

export function getAgent(id: string): AgentDef {
  const a = AGENTS.find((x) => x.id === id)
  if (!a) throw new Error(`Unknown agent "${id}". Use one of: ${AGENTS.map((x) => x.id).join(', ')}`)
  return a
}

// ---------- state ----------

interface AgentState {
  /** Agents that follow the active provider. */
  enabled: string[]
  /** JSON values llmgw replaced, per agent and file, keyed by JSON path. */
  restore: Record<string, Record<string, Record<string, { prev: unknown; ours: unknown }>>>
}
interface ActiveState {
  profileId: string | null
  at?: string
}

const AGENTS_FILE = 'agents.json'
const ACTIVE_FILE = 'active.json'

function readAgentState(): AgentState {
  const s = readState<Partial<AgentState>>(AGENTS_FILE, {})
  return { enabled: s.enabled ?? ['claude-code'], restore: s.restore ?? {} }
}

export function enabledAgents(): string[] {
  return readAgentState().enabled.filter((id) => AGENTS.some((a) => a.id === id))
}

export function setAgentEnabled(id: string, on: boolean): string[] {
  getAgent(id)
  const s = readAgentState()
  s.enabled = on ? [...new Set([...s.enabled, id])] : s.enabled.filter((x) => x !== id)
  writeState(AGENTS_FILE, s)
  return s.enabled
}

export function getActiveProfileId(): string | null {
  return readState<ActiveState>(ACTIVE_FILE, { profileId: null }).profileId
}

// ---------- applying ----------

export interface AgentFileChange {
  file: string
  status: 'changed' | 'created' | 'removed' | 'unchanged'
  backup?: string
}

export interface AgentResult {
  agentId: string
  name: string
  status: 'applied' | 'reset' | 'unchanged' | 'dry-run' | 'skipped' | 'manual' | 'error'
  files: AgentFileChange[]
  endpoint?: Endpoint
  message?: string
}

export interface AgentOptions {
  dryRun?: boolean
  port?: number
}

function writeAtomic(file: string, text: string): string | undefined {
  mkdirSync(path.dirname(file), { recursive: true })
  let backup: string | undefined
  if (existsSync(file)) {
    backup = `${file}.llmgw.bak`
    copyFileSync(file, backup)
  }
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, file)
  return backup
}

const pathKey = (p: (string | number)[]) => JSON.stringify(p)

function runEdits(agent: AgentDef, edits: AgentEdit[], opts: AgentOptions): AgentFileChange[] {
  const state = readAgentState()
  const mine = (state.restore[agent.id] ??= {})
  // Work out every file first, so one bad file leaves all of them untouched.
  const planned = edits.map((e) => {
    const old = existsSync(e.file) ? readFileSync(e.file, 'utf8') : null
    let next = e.transform ? e.transform(old) : old
    const rec = (mine[e.file] ??= {})
    for (const s of e.set ?? []) {
      const k = pathKey(s.path)
      const cur = next === null ? undefined : jsonGet(next, s.path)
      if (!(k in rec) && JSON.stringify(cur) !== JSON.stringify(s.value)) rec[k] = { prev: cur ?? null, ours: s.value }
      else if (k in rec) rec[k]!.ours = s.value
      next = jsonSet(next, s.path, s.value)
    }
    if (e.restore && next !== null) {
      for (const [k, r] of Object.entries(rec)) {
        const p = JSON.parse(k) as (string | number)[]
        if (JSON.stringify(jsonGet(next, p)) === JSON.stringify(r.ours)) next = jsonSet(next, p, r.prev ?? undefined)
      }
      delete mine[e.file]
    }
    if (next !== null && e.file.endsWith('.json') && !e.file.endsWith('chatLanguageModels.json')) readJsonc(next, e.file)
    return { file: e.file, old, next }
  })
  const out: AgentFileChange[] = []
  for (const p of planned) {
    if (p.next === p.old || (p.next === null && p.old === null)) {
      out.push({ file: p.file, status: 'unchanged' })
      continue
    }
    if (p.next !== null && p.old !== null && p.next.trim() === '' && p.old.trim() === '') {
      out.push({ file: p.file, status: 'unchanged' })
      continue
    }
    const status = p.next === null ? 'removed' : p.old === null ? 'created' : 'changed'
    if (opts.dryRun) {
      out.push({ file: p.file, status })
      continue
    }
    if (p.next === null) {
      copyFileSync(p.file, `${p.file}.llmgw.bak`)
      unlinkSync(p.file)
      out.push({ file: p.file, status, backup: `${p.file}.llmgw.bak` })
    } else out.push({ file: p.file, status, backup: writeAtomic(p.file, p.next) })
  }
  if (!opts.dryRun) {
    if (!Object.keys(mine).length) delete state.restore[agent.id]
    writeState(AGENTS_FILE, state)
  }
  return out
}

const fill = (s: string, ctx: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => ctx[k] ?? `{${k}}`)

/** Manual steps for an agent, filled in for a profile. */
export function manualSteps(agent: AgentDef, profile: Profile, port = DEFAULT_PORT): string[] {
  const ep = endpointFor(profile, ['openai', 'anthropic'], port)
  const { model } = mainModels(profile)
  return (agent.manual ?? []).map((s) => fill(s, { openai: ep?.baseUrl ?? '-', provider: profile.name, model }))
}

/** Point one agent at a profile. The stock Anthropic profile resets it instead. */
export function applyAgent(agent: AgentDef, profile: Profile, opts: AgentOptions = {}): AgentResult {
  const base = { agentId: agent.id, name: agent.name }
  try {
    const provider = getProvider(profile.provider)
    if (provider.transport === 'default') return resetAgent(agent, opts)
    if (!agent.plan) return { ...base, status: 'manual', files: [], message: manualSteps(agent, profile, opts.port).join('\n') }
    const endpoint = endpointFor(profile, agent.api, opts.port)
    if (!endpoint) {
      return { ...base, status: 'skipped', files: [], message: `${agent.name} needs ${agent.api.join(' or ')} API; ${profile.name} does not offer it` }
    }
    const { key } = resolveApiKey(profile)
    if (provider.needsApiKey && !key) return { ...base, status: 'error', files: [], message: `Profile "${profile.id}" has no API key` }
    const { model, small, models } = mainModels(profile)
    if (!model) return { ...base, status: 'error', files: [], message: `Map a model for ${profile.name} first (Model Mapping)` }
    const ctx: AgentContext = { profile, provider, key: key ?? 'local', endpoint, model, small, models, port: opts.port ?? DEFAULT_PORT }
    const files = runEdits(agent, agent.plan(ctx), opts)
    const changed = files.some((f) => f.status !== 'unchanged')
    return { ...base, status: opts.dryRun ? 'dry-run' : changed ? 'applied' : 'unchanged', files, endpoint }
  } catch (e) {
    return { ...base, status: 'error', files: [], message: (e as Error).message }
  }
}

/** Remove everything llmgw wrote for an agent and put back the values it replaced. */
export function resetAgent(agent: AgentDef, opts: AgentOptions = {}): AgentResult {
  const base = { agentId: agent.id, name: agent.name }
  if (!agent.unplan) return { ...base, status: 'manual', files: [] }
  try {
    const files = runEdits(agent, agent.unplan(), opts)
    const changed = files.some((f) => f.status !== 'unchanged')
    return { ...base, status: opts.dryRun ? 'dry-run' : changed ? 'reset' : 'unchanged', files }
  } catch (e) {
    return { ...base, status: 'error', files: [], message: (e as Error).message }
  }
}

export interface AgentView {
  id: string
  name: string
  vendor: string
  kind: AgentKind
  support: AgentSupport
  api: ApiStyle[]
  paths: { win: string; mac: string }[]
  files: string[]
  docs: string
  note?: string
  installed: boolean
  detectedAt: string | null
  enabled: boolean
  /** Whether the active profile has an endpoint this agent can use. */
  compatible: boolean | null
  manual?: string[]
  install: InstallSpec & { command: string | null }
}

export function listAgents(profile?: Profile | null, port = DEFAULT_PORT): AgentView[] {
  const enabled = new Set(enabledAgents())
  return AGENTS.map((a) => {
    const at = a.detect()
    const isDefault = profile ? getProvider(profile.provider).transport === 'default' : false
    return {
      id: a.id,
      name: a.name,
      vendor: a.vendor,
      kind: a.kind,
      support: a.support,
      api: a.api,
      paths: a.paths,
      files: a.files(),
      docs: a.docs,
      note: a.note,
      installed: Boolean(at),
      detectedAt: at,
      enabled: enabled.has(a.id),
      compatible: profile ? isDefault || Boolean(endpointFor(profile, a.api, port)) : null,
      manual: profile && a.manual ? manualSteps(a, profile, port) : a.manual,
      install: { ...(INSTALL[a.id] ?? {}), command: installCommand(a.id) },
    }
  })
}

export interface SelectResult {
  profileId: string
  agents: AgentResult[]
}

/** Make a profile the active provider: every enabled agent is switched to it. */
export function selectProfile(profile: Profile, opts: AgentOptions & { agents?: string[] } = {}): SelectResult {
  const ids = opts.agents ?? enabledAgents()
  const seen = new Set<string>()
  const agents: AgentResult[] = []
  for (const id of ids) {
    const agent = getAgent(id)
    // Claude Code CLI and its IDE extensions share one file: switch it once.
    const fileKey = agent.files().join('|')
    if (agent.plan && seen.has(fileKey)) {
      agents.push({ agentId: agent.id, name: agent.name, status: 'unchanged', files: [], message: 'Shares its settings file with Claude Code' })
      continue
    }
    seen.add(fileKey)
    agents.push(applyAgent(agent, profile, opts))
  }
  if (!opts.dryRun) writeState(ACTIVE_FILE, { profileId: profile.id, at: new Date().toISOString() })
  return { profileId: profile.id, agents }
}


// ---------- installing agents ----------

export interface InstallSpec {
  /** PowerShell command on Windows. */
  win?: string
  /** bash command on macOS. */
  mac?: string
  /** Download page when there is no command for this OS. */
  url?: string
}

/** winget install that also succeeds when the package is already installed (winget then exits non-zero). */
const winget = (id: string) =>
  `winget install --id ${id} -e --accept-source-agreements --accept-package-agreements; if ($LASTEXITCODE -ne 0) { winget list --id ${id} -e --accept-source-agreements | Out-Host; if ($LASTEXITCODE -eq 0) { Write-Output 'Already installed'; exit 0 } else { exit $LASTEXITCODE } }`
const npm = (pkg: string): InstallSpec => ({ win: `npm install -g ${pkg}`, mac: `npm install -g ${pkg}` })
const vsix = (id: string, url: string): InstallSpec => ({ win: `code --install-extension ${id}`, mac: `code --install-extension ${id}`, url })

/** The vendors' own install commands (npm packages checked on npmjs.com, scripts on the vendors' sites, 2026-11-26). */
export const INSTALL: Record<string, InstallSpec> = {
  'claude-code': { win: 'irm https://claude.ai/install.ps1 | iex', mac: 'curl -fsSL https://claude.ai/install.sh | bash' },
  'claude-desktop': { win: winget('Anthropic.Claude'), mac: 'brew install --cask claude', url: 'https://claude.com/download' },
  'claude-code-ide': vsix('anthropic.claude-code', 'https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code'),
  codex: npm('@openai/codex'),
  'gemini-cli': npm('@google/gemini-cli'),
  'qwen-code': npm('@qwen-code/qwen-code'),
  opencode: npm('opencode-ai'),
  'kilo-code': npm('@kilocode/cli'),
  crush: npm('@charmland/crush'),
  aider: { win: 'python -m pip install -U aider-install; aider-install', mac: 'python3 -m pip install -U aider-install && aider-install' },
  goose: { mac: 'curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash', url: 'https://goose-docs.ai/docs/getting-started/installation' },
  continue: vsix('Continue.continue', 'https://marketplace.visualstudio.com/items?itemName=Continue.continue'),
  cline: npm('cline'),
  zed: { win: winget('ZedIndustries.Zed'), mac: 'brew install --cask zed', url: 'https://zed.dev/download' },
  'copilot-vscode': vsix('GitHub.copilot-chat', 'https://marketplace.visualstudio.com/items?itemName=GitHub.copilot-chat'),
  'factory-droid': { win: 'irm https://app.factory.ai/cli/windows | iex', mac: 'curl -fsSL https://app.factory.ai/cli | sh' },
  'kimi-code': npm('@moonshot-ai/kimi-code'),
  'mistral-vibe': { win: 'uv tool install --python 3.14 mistral-vibe', mac: 'curl -LsSf https://mistral.ai/vibe/install.sh | bash', url: 'https://docs.mistral.ai/vibe/code/cli' },
  pi: { win: 'npm install -g --ignore-scripts @earendil-works/pi-coding-agent', mac: 'npm install -g --ignore-scripts @earendil-works/pi-coding-agent' },
  cursor: { win: winget('Anysphere.Cursor'), mac: 'brew install --cask cursor', url: 'https://cursor.com/download' },
  openhands: { url: 'https://docs.openhands.dev/' },
}

/** The install command for this OS, if there is one. */
export function installCommand(id: string): string | null {
  const spec = INSTALL[id]
  if (!spec) return null
  const cmd = (process.platform === 'win32' ? spec.win : spec.mac) ?? null
  // Tests and demos: print what would run instead of installing anything.
  if (cmd && process.env.LLMGW_FAKE_INSTALL === '1') return `echo "simulated install"; echo ${JSON.stringify(cmd.replace(/[$`"]/g, ''))}; echo done`
  return cmd
}
