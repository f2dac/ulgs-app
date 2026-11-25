import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import path from 'node:path'
import type { ClaudeSettings, DiffEntry } from './types.ts'

export class SettingsParseError extends Error {
  constructor(
    public file: string,
    cause: unknown,
  ) {
    super(`${file} is not valid JSON, so it was left untouched (${(cause as Error).message})`)
    this.name = 'SettingsParseError'
  }
}

export interface ReadResult {
  exists: boolean
  data: ClaudeSettings
}

export function readSettings(file: string): ReadResult {
  if (!existsSync(file)) return { exists: false, data: {} }
  const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  if (raw.trim() === '') return { exists: true, data: {} }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch (e) {
    throw new SettingsParseError(file, e)
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new SettingsParseError(file, new Error('top level must be an object'))
  }
  return { exists: true, data: data as ClaudeSettings }
}

/** A patch to settings. `null` in env removes that key; `availableModels: null` removes the list. */
export interface SettingsPatch {
  env?: Record<string, string | null>
  availableModels?: string[] | null
}

/** Non-destructive merge: only the keys named in the patch change; everything else is kept. */
export function mergeSettings(existing: ClaudeSettings, patch: SettingsPatch): ClaudeSettings {
  const next: ClaudeSettings = structuredClone(existing)
  if (patch.env) {
    const env: Record<string, string> = { ...(next.env ?? {}) }
    for (const [k, v] of Object.entries(patch.env)) {
      if (v === null) delete env[k]
      else env[k] = v
    }
    if (Object.keys(env).length) next.env = env
    else delete next.env
  }
  if (patch.availableModels !== undefined) {
    const mp = { ...(next.modelPicker ?? {}) }
    if (patch.availableModels === null) delete mp.availableModels
    else mp.availableModels = [...new Set(patch.availableModels)]
    if (Object.keys(mp).length) next.modelPicker = mp
    else delete next.modelPicker
  }
  return next
}

const SECRET = /TOKEN|KEY|SECRET/i

export function mask(key: string, value: string | null): string | null {
  if (value === null || !SECRET.test(key)) return value
  if (value.length <= 10) return '****'
  return `${value.slice(0, 8)}…${value.slice(-4)}`
}

/** Human-readable diff of the parts llmgw manages. Secrets are masked. */
export function diffSettings(before: ClaudeSettings, after: ClaudeSettings): DiffEntry[] {
  const out: DiffEntry[] = []
  const keys = new Set([...Object.keys(before.env ?? {}), ...Object.keys(after.env ?? {})])
  for (const k of [...keys].sort()) {
    const b = before.env?.[k] ?? null
    const a = after.env?.[k] ?? null
    if (b !== a) out.push({ key: `env.${k}`, before: mask(k, b), after: mask(k, a) })
  }
  const bm = before.modelPicker?.availableModels
  const am = after.modelPicker?.availableModels
  if (JSON.stringify(bm ?? null) !== JSON.stringify(am ?? null)) {
    out.push({
      key: 'modelPicker.availableModels',
      before: bm ? `${bm.length} models` : null,
      after: am ? `${am.length} models` : null,
    })
  }
  return out
}

export interface WriteResult {
  backup?: string
}

/** Back up the current file to <file>.bak, then write atomically (temp file + rename). */
export function writeSettings(file: string, data: ClaudeSettings): WriteResult {
  mkdirSync(path.dirname(file), { recursive: true })
  let backup: string | undefined
  if (existsSync(file)) {
    backup = `${file}.bak`
    copyFileSync(file, backup)
  }
  const text = `${JSON.stringify(data, null, 2)}\n`
  JSON.parse(text) // never write something we could not read back
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, file)
  return { backup }
}
