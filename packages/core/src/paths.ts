import { homedir } from 'node:os'
import path from 'node:path'

/** Home directory. LLMGW_FAKE_HOME lets tests and demos run without touching the real one. */
export function home(): string {
  return process.env.LLMGW_FAKE_HOME || homedir()
}

/** Where llmgw keeps its own state (targets, profiles). */
export function stateDir(): string {
  return process.env.LLMGW_HOME || path.join(home(), '.llmgw')
}

export function userSettingsPath(): string {
  return path.join(home(), '.claude', 'settings.json')
}

/**
 * Project settings file. Defaults to settings.local.json, which Claude Code keeps out of git,
 * because the file carries the API key. `shared` selects the committed settings.json.
 */
export function projectSettingsPath(projectDir: string, shared = false, p: typeof path = path): string {
  return p.join(projectDir, '.claude', shared ? 'settings.json' : 'settings.local.json')
}

/** Expand a leading ~ and resolve to an absolute path. */
export function resolveDir(input: string): string {
  let s = input.trim().replace(/^["']|["']$/g, '')
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) s = path.join(home(), s.slice(1))
  return path.resolve(s)
}
