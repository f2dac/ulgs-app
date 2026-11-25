import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { projectSettingsPath, resolveDir, userSettingsPath } from './paths.ts'
import { readState, writeState } from './store.ts'
import type { Target } from './types.ts'

const FILE = 'targets.json'

export const USER_TARGET: Target = { id: 'user', kind: 'user', path: '', label: 'User (~/.claude)' }

function norm(p: string): string {
  const r = path.resolve(p)
  return process.platform === 'win32' ? r.toLowerCase() : r
}

function slug(dir: string, taken: Set<string>): string {
  const base =
    path
      .basename(dir)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'project'
  let id = base
  for (let i = 2; taken.has(id) || id === 'user' || id === 'all'; i++) id = `${base}-${i}`
  return id
}

/** Project targets the user registered. */
export function listProjectTargets(): Target[] {
  return readState<Target[]>(FILE, [])
}

/** Every target: the user scope first, then the registered projects. */
export function listTargets(): Target[] {
  return [USER_TARGET, ...listProjectTargets()]
}

export interface AddOutcome {
  input: string
  status: 'added' | 'exists' | 'error'
  target?: Target
  error?: string
}

/** Register several project folders at once. One bad path does not stop the rest. */
export function addTargets(inputs: string[]): AddOutcome[] {
  const targets = listProjectTargets()
  const out: AddOutcome[] = []
  for (const input of inputs) {
    const dir = resolveDir(input)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      out.push({ input, status: 'error', error: `Not a folder: ${dir}` })
      continue
    }
    const found = targets.find((t) => norm(t.path) === norm(dir))
    if (found) {
      out.push({ input, status: 'exists', target: found })
      continue
    }
    const t: Target = {
      id: slug(dir, new Set(targets.map((x) => x.id))),
      kind: 'project',
      path: dir,
      label: path.basename(dir) || dir,
    }
    targets.push(t)
    out.push({ input, status: 'added', target: t })
  }
  writeState(FILE, targets)
  return out
}

/** Remove by id or by path. Returns the removed targets. */
export function removeTargets(refs: string[]): Target[] {
  const targets = listProjectTargets()
  const gone = targets.filter((t) => refs.some((r) => r === t.id || norm(resolveDir(r)) === norm(t.path)))
  writeState(
    FILE,
    targets.filter((t) => !gone.includes(t)),
  )
  return gone
}

/** Resolve "all", ids, or paths to targets. Throws on an unknown reference. */
export function resolveTargets(refs: string[]): Target[] {
  const all = listTargets()
  if (refs.length === 1 && refs[0] === 'all') return all
  if (refs.length === 1 && refs[0] === 'projects') return all.filter((t) => t.kind === 'project')
  return refs.map((r) => {
    const t = all.find((x) => x.id === r || (x.kind === 'project' && norm(x.path) === norm(resolveDir(r))))
    if (!t) throw new Error(`Unknown target "${r}". Run "llmgw targets list" to see the registered ones.`)
    return t
  })
}

export function settingsFileFor(t: Target, shared = false): string {
  return t.kind === 'user' ? userSettingsPath() : projectSettingsPath(t.path, shared)
}
