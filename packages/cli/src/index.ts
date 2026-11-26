#!/usr/bin/env bun
import { parseArgs } from 'node:util'
import {
  DEFAULT_PORT,
  applyAgent,
  installCommand,
  getActiveProfileId,
  getAgent,
  listAgents,
  resetAgent,
  selectProfile,
  setAgentEnabled,
  type AgentResult,
  PROVIDERS,
  USER_TARGET,
  addTargets,
  applyProfile,
  getProfile,
  findProfile,
  getProvider,
  inspectTargets,
  listProfiles,
  listTargets,
  redactProfile,
  removeTargets,
  resetTargets,
  resolveDir,
  resolveTargets,
  saveProfile,
  secretBackend,
  testConnection,
  testProfile,
  type ModelMap,
  type SwitchResult,
  type Target,
} from '@llmgw/core'

const HELP = `llmgw — switch Claude Code between LLM gateways

Usage: llmgw <command> [options]

Providers and profiles
  connect <provider> [--key K] [--clear-key] [--base-url U] [--as ID] [--set-active]
                                   Save a connection (providers: ${PROVIDERS.map((p) => p.id).join(', ')})
                                   --key is stored encrypted in ~/.llmgw/secrets.json. Without a saved
                                   key, the provider's env var is used (LLMGW_API_KEY for llmgateway).
  test [profile]                   Test the connection of a profile (default: llmgateway)
  map [--profile ID] [--opus M] [--sonnet M] [--haiku M] [--fable M] [--small-fast M]
                                   Map Claude aliases to gateway models
  models add|remove|list [ids...] [--profile ID]
                                   Manage the model picker list
  profiles                         List saved profiles

Targets (project folders)
  targets add <path...>            Register one or many project folders
  targets list                     Show every target and the gateway it uses now
  targets remove <id|path...>      Forget folders (their settings files are left alone)

Active provider and agents
  select <profile> [--agents a,b]  Make a profile the active provider: every enabled agent switches to it
  agents [list]                    Every supported agent, where its config lives and whether it is installed
  agents enable|disable <id...>    Choose which agents follow the active provider
  agents install <id>              Run the agent's official install command
  agents apply|reset <id> [--profile P]
                                   Point one agent at a profile, or remove what llmgw wrote

Switching project folders (Claude Code)
  switch <profile> [--targets all|projects|id,id,...] [--dry-run]
                                   Apply one profile to many targets at once
  status                           Show providers, profiles and targets
  reset [--scope user|project|all] Remove every llmgw-managed setting
  serve [--port ${DEFAULT_PORT}]             Start the local API and the OpenAI-compatible proxy

Where to write (connect --set-active, map, models, switch, reset)
  --global            the user settings (~/.claude/settings.json)
  --project [dir]     one project folder (default: current folder)
  --targets LIST      registered targets: all, projects, or ids separated by commas
  --shared            for projects, write settings.json (committed) instead of settings.local.json

Other
  --dry-run           show what would change without writing
  --json              machine-readable output
`

const { values: f, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  strict: false,
  options: {
    key: { type: 'string' },
    'base-url': { type: 'string' },
    as: { type: 'string' },
    name: { type: 'string' },
    'set-active': { type: 'boolean' },
    'clear-key': { type: 'boolean' },
    profile: { type: 'string' },
    opus: { type: 'string' },
    sonnet: { type: 'string' },
    haiku: { type: 'string' },
    fable: { type: 'string' },
    'small-fast': { type: 'string' },
    discovery: { type: 'boolean' },
    targets: { type: 'string' },
    global: { type: 'boolean' },
    project: { type: 'boolean' },
    scope: { type: 'string' },
    shared: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    agents: { type: 'string' },
    port: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const json = Boolean(f.json)
const tty = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code: number) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
const green = c(32)
const red = c(31)
const yellow = c(33)
const dim = c(2)
const bold = c(1)

function out(data: unknown, text: () => void): void {
  if (json) console.log(JSON.stringify(data, null, 2))
  else text()
}

function table(rows: string[][]): void {
  const strip = (s: string) => s.replace(/\x1b\[\d+m/g, '')
  const w = rows[0]!.map((_, i) => Math.max(...rows.map((r) => strip(r[i] ?? '').length)))
  for (const r of rows) console.log(r.map((cell, i) => cell + ' '.repeat(w[i]! - strip(cell).length)).join('  ').trimEnd())
}

/** Targets named by --global / --project [dir] / --targets. Empty when none was given. */
function pickTargets(rest: string[] = []): Target[] {
  const picked: Target[] = []
  if (f.global) picked.push(USER_TARGET)
  if (f.project) {
    const dir = resolveDir(rest[0] ?? process.cwd())
    const res = addTargets([dir])[0]!
    if (res.status === 'error') throw new Error(res.error)
    picked.push(res.target!)
  }
  const list = str(f.targets)
  if (list) picked.push(...resolveTargets(list.split(',').map((s) => s.trim()).filter(Boolean)))
  return [...new Map(picked.map((t) => [t.id, t])).values()]
}

const ICON: Record<SwitchResult['status'], string> = {
  applied: green('✔ applied'),
  unchanged: dim('• unchanged'),
  'dry-run': yellow('~ would change'),
  error: red('✖ error'),
}

function report(results: SwitchResult[], title: string): void {
  out({ results }, () => {
    console.log(bold(title))
    if (!results.length) return console.log(dim('  no targets'))
    table(results.map((r) => [`  ${ICON[r.status]}`, r.label, dim(r.file)]))
    for (const r of results) {
      if (r.error) console.log(red(`  ${r.label}: ${r.error}`))
      if (f['dry-run'] && r.changes.length) {
        console.log(`\n  ${bold(r.label)}`)
        for (const ch of r.changes) console.log(`    ${ch.key}: ${dim(ch.before ?? '(unset)')} → ${ch.after ?? '(removed)'}`)
      }
    }
    const n = (s: SwitchResult['status']) => results.filter((r) => r.status === s).length
    console.log(
      `\n  ${n('applied')} applied, ${n('unchanged')} unchanged, ${n('dry-run')} dry-run, ${n('error')} failed` +
        (n('applied') ? dim('  (previous files saved as .bak)') : ''),
    )
  })
  if (results.some((r) => r.status === 'error')) process.exitCode = 1
}

const opts = () => ({ dryRun: Boolean(f['dry-run']), shared: Boolean(f.shared), port: Number(str(f.port)) || DEFAULT_PORT })

function applyIfAsked(profileId: string, rest: string[] = []): void {
  const targets = pickTargets(rest)
  if (!targets.length) {
    if (!json) console.log(dim(`  Saved to the profile only. Apply it with: llmgw switch ${profileId} --targets all`))
    return
  }
  report(applyProfile(getProfile(profileId), targets, opts()), `Switch to ${getProfile(profileId).name}`)
}

async function main(): Promise<void> {
  const [cmd, ...rest] = positionals
  if (!cmd || f.help || cmd === 'help') return void console.log(HELP)

  switch (cmd) {
    case 'connect': {
      const providerId = rest[0]
      if (!providerId) throw new Error('Usage: llmgw connect <provider> [--key K] [--base-url U]')
      const provider = getProvider(providerId)
      const id = str(f.as) ?? provider.id
      const profile = saveProfile({
        id,
        provider: provider.id,
        name: str(f.name),
        baseUrl: str(f['base-url']),
        apiKey: f['clear-key'] ? null : str(f.key),
        modelDiscovery: f.discovery === undefined ? undefined : Boolean(f.discovery),
      })
      const test = provider.transport === 'default' ? null : await testProfile(profile)
      out({ profile: redactProfile(profile), test }, () => {
        console.log(`${green('✔')} Saved profile ${bold(profile.id)} → ${profile.baseUrl}`)
        if (test) printTest(test)
      })
      if (f['set-active'] && !f.global && !f.project && !f.targets) f.global = true
      applyIfAsked(profile.id, [])
      break
    }
    case 'test': {
      const profile = getProfile(rest[0] ?? str(f.profile) ?? 'llmgateway')
      const res = await testProfile(profile, { baseUrl: str(f['base-url']), apiKey: str(f.key) })
      out({ profile: profile.id, ...res, models: undefined }, () => {
        console.log(`${bold(profile.name)}  ${dim(profile.baseUrl)}`)
        printTest(res)
      })
      if (!res.success) process.exitCode = 1
      break
    }
    case 'map': {
      const id = str(f.profile) ?? 'llmgateway'
      const models: ModelMap = {}
      if (str(f.opus)) models.opus = str(f.opus)
      if (str(f.sonnet)) models.sonnet = str(f.sonnet)
      if (str(f.haiku)) models.haiku = str(f.haiku)
      if (str(f.fable)) models.fable = str(f.fable)
      if (str(f['small-fast'])) models.smallFast = str(f['small-fast'])
      const profile = Object.keys(models).length ? saveProfile({ id, models }) : getProfile(id)
      out({ profile: redactProfile(profile) }, () => {
        console.log(bold(`Model mapping for ${profile.name}`))
        table(
          (['opus', 'sonnet', 'haiku', 'fable', 'smallFast'] as const).map((a) => [`  ${a}`, profile.models[a] ?? dim('(Claude default)')]),
        )
      })
      applyIfAsked(id, [])
      break
    }
    case 'models': {
      const [sub, ...ids] = rest
      const id = str(f.profile) ?? 'llmgateway'
      const cur = getProfile(id)
      let list = cur.availableModels
      if (sub === 'add') list = [...list, ...ids]
      else if (sub === 'remove') list = list.filter((m) => !ids.includes(m))
      else if (sub !== 'list' && sub !== undefined) throw new Error('Usage: llmgw models add|remove|list [ids...]')
      const profile = sub === 'add' || sub === 'remove' ? saveProfile({ id, availableModels: list }) : cur
      out({ profile: profile.id, availableModels: profile.availableModels }, () => {
        console.log(bold(`${profile.availableModels.length} models in the picker for ${profile.name}`))
        for (const m of profile.availableModels) console.log(`  ${m}`)
      })
      if (sub === 'add' || sub === 'remove') applyIfAsked(id, [])
      break
    }
    case 'profiles': {
      const all = listProfiles().map(redactProfile)
      out({ profiles: all }, () =>
        table([
          [bold('ID'), bold('PROVIDER'), bold('BASE URL'), bold('KEY')],
          ...all.map((p) => [p.id, p.provider, p.baseUrl, keyLabel(p)]),
        ]),
      )
      break
    }
    case 'targets': {
      const [sub, ...args] = rest
      if (sub === 'add') {
        if (!args.length) throw new Error('Usage: llmgw targets add <path...>')
        const res = addTargets(args)
        out({ results: res }, () => {
          for (const r of res) {
            if (r.status === 'added') console.log(`${green('✔ added')}   ${bold(r.target!.id)}  ${dim(r.target!.path)}`)
            else if (r.status === 'exists') console.log(`${dim('• exists')}  ${r.target!.id}  ${dim(r.target!.path)}`)
            else console.log(`${red('✖ error')}   ${r.error}`)
          }
        })
        if (res.some((r) => r.status === 'error')) process.exitCode = 1
      } else if (sub === 'remove' || sub === 'rm') {
        const gone = removeTargets(args)
        out({ removed: gone }, () => console.log(gone.length ? `Removed: ${gone.map((t) => t.id).join(', ')}` : 'Nothing matched.'))
      } else if (sub === 'list' || sub === undefined) {
        printTargets()
      } else throw new Error('Usage: llmgw targets add|list|remove')
      break
    }
    case 'switch': {
      const id = rest[0]
      if (!id) throw new Error('Usage: llmgw switch <profile> --targets all|projects|id,id')
      const profile = getProfile(id)
      const targets = pickTargets(rest.slice(1))
      if (!targets.length) throw new Error('Name where to switch: --targets all, --targets id,id, --global, or --project [dir]')
      report(applyProfile(profile, targets, opts()), `${f['dry-run'] ? 'Dry run: switch' : 'Switch'} ${targets.length} target(s) to ${profile.name}`)
      if (!json && !f['dry-run'] && getProvider(profile.provider).transport === 'proxy') {
        console.log(yellow(`\n  This profile runs through the local proxy. Keep it running: llmgw serve`))
      }
      break
    }
    case 'reset': {
      const scope = str(f.scope)
      if (scope === 'user') f.global = true
      else if (scope === 'project') f.project = true
      else if (scope === 'all') f.targets = 'all'
      else if (scope) throw new Error('--scope must be user, project or all')
      const targets = pickTargets(rest)
      if (!targets.length) throw new Error('Name what to reset: --scope user|project|all or --targets ...')
      report(resetTargets(targets, opts()), `Reset ${targets.length} target(s) to Anthropic default`)
      break
    }
    case 'select': {
      const id = rest[0]
      if (!id) throw new Error('Usage: llmgw select <profile> [--agents a,b]')
      const res = selectProfile(getProfile(id), { dryRun: Boolean(f['dry-run']), port: Number(str(f.port)) || DEFAULT_PORT, agents: str(f.agents)?.split(',').map((x) => x.trim()).filter(Boolean) })
      out(res, () => {
        console.log(bold(`${f['dry-run'] ? 'Dry run: ' : ''}Active provider → ${getProfile(id).name}`))
        printAgentResults(res.agents)
      })
      if (res.agents.some((a) => a.status === 'error')) process.exitCode = 1
      break
    }
    case 'agents': {
      const [sub, ...ids] = rest
      if (sub === 'enable' || sub === 'disable') {
        if (!ids.length) throw new Error(`Usage: llmgw agents ${sub} <id...>`)
        let now: string[] = []
        for (const id of ids) now = setAgentEnabled(id, sub === 'enable')
        out({ enabled: now }, () => console.log(`Enabled: ${now.join(', ') || dim('none')}`))
      } else if (sub === 'install') {
        const agent = getAgent(ids[0] ?? '')
        const cmd = installCommand(agent.id)
        if (!cmd) throw new Error(`${agent.name} has no install command for this OS. See ${agent.docs}`)
        console.log(dim(`$ ${cmd}`))
        const { spawnSync } = await import('node:child_process')
        const r = process.platform === 'win32'
          ? spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { stdio: 'inherit' })
          : spawnSync('/bin/bash', ['-lc', cmd], { stdio: 'inherit' })
        process.exitCode = r.status ?? 1
      } else if (sub === 'apply' || sub === 'reset') {
        const agent = getAgent(ids[0] ?? '')
        const profileId = str(f.profile) ?? getActiveProfileId()
        if (sub === 'apply' && !profileId) throw new Error('Name a profile with --profile, or run llmgw select <profile> first')
        const r = sub === 'apply' ? applyAgent(agent, getProfile(profileId!), { dryRun: Boolean(f['dry-run']), port: Number(str(f.port)) || DEFAULT_PORT }) : resetAgent(agent, { dryRun: Boolean(f['dry-run']) })
        out(r, () => printAgentResults([r]))
        if (r.status === 'error') process.exitCode = 1
      } else if (sub === 'list' || sub === undefined) {
        const active = getActiveProfileId()
        const views = listAgents(active ? findProfile(active) ?? null : null)
        out({ activeProfileId: active, agents: views }, () => {
          console.log(`${bold('Active provider')}: ${active ?? dim('none (run llmgw select <profile>)')}\n`)
          table([
            [bold('ID'), bold('ON'), bold('INSTALLED'), bold('SUPPORT'), bold('CONFIG')],
            ...views.map((v) => [v.id, v.enabled ? green('●') : dim('○'), v.installed ? green('yes') : dim('no'), v.support, process.platform === 'darwin' ? v.paths[0]!.mac : v.paths[0]!.win]),
          ])
        })
      } else throw new Error('Usage: llmgw agents [list] | enable|disable <id...> | install <id> | apply|reset <id> [--profile P]')
      break
    }
    case 'status': {
      const profiles = listProfiles()
      const states = inspectTargets(listTargets(), profiles, Boolean(f.shared))
      out({ profiles: profiles.map(redactProfile), targets: states }, () => {
        console.log(bold('Profiles'))
        table(profiles.map((p) => [`  ${p.id}`, p.baseUrl, keyLabel(redactProfile(p))]))
        console.log(dim(`  keys: ~/.llmgw/secrets.json (AES-256-GCM, master key ${secretBackend() === 'dpapi' ? 'protected by Windows DPAPI' : secretBackend() === 'file' ? 'in a 0600 file' : 'not created yet'})`))
        console.log(`\n${bold('Targets')}`)
        printTargets(true)
      })
      break
    }
    case 'serve': {
      const { startServer } = await import('@llmgw/server')
      const port = Number(str(f.port)) || DEFAULT_PORT
      startServer({ port })
      console.log(`${green('✔')} llmgw API and proxy on ${bold(`http://127.0.0.1:${port}`)}`)
      console.log(dim(`  proxy base URL: http://127.0.0.1:${port}/proxy/<profile>   (Ctrl+C to stop)`))
      break
    }
    default:
      throw new Error(`Unknown command "${cmd}". Run "llmgw --help".`)
  }
}

function keyLabel(p: ReturnType<typeof redactProfile>): string {
  if (p.keySource === 'saved') return green(`saved ${p.keyHint ?? ''}`.trim())
  if (p.keySource === 'env') return green(`from ${p.keyEnv}`)
  return dim('none')
}

function printAgentResults(results: AgentResult[]): void {
  const mark: Record<AgentResult['status'], string> = {
    applied: green('✔ applied'), reset: green('✔ reset'), unchanged: dim('• unchanged'), 'dry-run': yellow('~ would change'),
    skipped: yellow('– skipped'), manual: yellow('☞ manual'), error: red('✖ error'),
  }
  for (const r of results) {
    console.log(`  ${mark[r.status]}  ${bold(r.name)}${r.endpoint ? dim(`  ${r.endpoint.style} ${r.endpoint.baseUrl}`) : ''}`)
    for (const file of r.files.filter((x) => x.status !== 'unchanged')) console.log(dim(`      ${file.status} ${file.file}`))
    if (r.message) for (const line of r.message.split('\n')) console.log(`      ${r.status === 'error' ? red(line) : line}`)
  }
}

function printTest(res: Awaited<ReturnType<typeof testConnection>>): void {
  if (res.success) console.log(`  ${green(`✅ Success! (${res.status} OK, ${res.latency}ms)`)}  ${res.modelCount} models available`)
  else console.log(`  ${red(`❌ Failed: ${res.error}`)}  ${dim(`${res.latency}ms`)}`)
}

function printTargets(nested = false): void {
  const states = inspectTargets(listTargets(), listProfiles(), Boolean(f.shared))
  const pad = nested ? '  ' : ''
  out({ targets: states }, () => {
    table([
      [`${pad}${bold('ID')}`, bold('GATEWAY'), bold('FOLDER')],
      ...states.map((s) => [
        `${pad}${s.target.id}`,
        s.error ? red('unreadable settings') : s.baseUrl ? green(s.gateway) : dim(s.gateway),
        dim(s.target.kind === 'user' ? '~/.claude' : s.target.path),
      ]),
    ])
    if (states.length === 1) console.log(dim(`\n${pad}No project folders yet. Add some: llmgw targets add <path...>`))
  })
}

main().catch((e: Error) => {
  if (json) console.log(JSON.stringify({ error: e.message }))
  else console.error(red(`Error: ${e.message}`))
  process.exit(1)
})
