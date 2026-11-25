import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { stateDir } from './paths.ts'

export function readState<T>(name: string, fallback: T): T {
  const file = path.join(stateDir(), name)
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    throw new Error(`${file} is corrupted. Fix or delete it, then retry.`)
  }
}

export function writeState(name: string, data: unknown): void {
  const dir = stateDir()
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}
