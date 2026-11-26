import { spawnSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { stateDir } from './paths.ts'
import { readState, writeState } from './store.ts'

/**
 * API keys live in secrets.json, encrypted with AES-256-GCM, never in profiles.json.
 *
 * The AES master key sits in secret.key next to it. On Windows the master key is wrapped with
 * DPAPI (the same Windows user-bound protection Electron's safeStorage uses), so a copy of the
 * .llmgw folder is useless on another account or machine. Elsewhere, or when DPAPI cannot be
 * reached, the master key is stored as a 0600 file. LLMGW_SECRET_BACKEND=file forces that.
 */

const SECRETS_FILE = 'secrets.json'
const KEY_FILE = 'secret.key'

interface SecretsFile {
  version: 1
  keys: Record<string, string>
}

const masterCache = new Map<string, Buffer>()

function powershell(): string {
  const root = process.env.SystemRoot || 'C:\\Windows'
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

type Ffi = typeof import('bun:ffi')

/** DPAPI straight through crypt32.dll with Bun FFI: a few ms, no child process. */
function dpapiFfi(op: 'Protect' | 'Unprotect', input: Buffer): Buffer | null {
  if (typeof Bun === 'undefined' || process.arch !== 'x64') return null
  try {
    const ffi = require('bun:ffi') as Ffi
    const sig = { args: ['ptr', 'ptr', 'ptr', 'ptr', 'ptr', 'u32', 'ptr'], returns: 'i32' } as const
    const crypt = ffi.dlopen('crypt32.dll', { CryptProtectData: sig, CryptUnprotectData: sig })
    const kernel = ffi.dlopen('kernel32.dll', { LocalFree: { args: ['ptr'], returns: 'ptr' } })
    try {
      // DATA_BLOB on x64: DWORD cbData, 4 bytes padding, BYTE* pbData.
      const data = Buffer.from(input)
      const inBlob = Buffer.alloc(16)
      inBlob.writeUInt32LE(data.length, 0)
      inBlob.writeBigUInt64LE(BigInt(ffi.ptr(data)), 8)
      const outBlob = Buffer.alloc(16)
      const UI_FORBIDDEN = 0x1
      const fn = op === 'Protect' ? crypt.symbols.CryptProtectData : crypt.symbols.CryptUnprotectData
      if (!fn(ffi.ptr(inBlob), null, null, null, null, UI_FORBIDDEN, ffi.ptr(outBlob))) return null
      const len = outBlob.readUInt32LE(0)
      const at = Number(outBlob.readBigUInt64LE(8))
      const out = Buffer.from(ffi.toArrayBuffer(at as never, 0, len).slice(0))
      kernel.symbols.LocalFree(at as never)
      return out
    } finally {
      crypt.close()
      kernel.close()
    }
  } catch {
    return null
  }
}

/** DPAPI Protect or Unprotect on base64 input. Bun FFI first, Windows PowerShell as a fallback. */
function dpapi(op: 'Protect' | 'Unprotect', b64: string): string | null {
  if (process.platform !== 'win32' || process.env.LLMGW_SECRET_BACKEND === 'file') return null
  const fast = dpapiFfi(op, Buffer.from(b64, 'base64'))
  if (fast) return fast.toString('base64')
  const script =
    'Add-Type -AssemblyName System.Security;' +
    '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());' +
    `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${op}($b,$null,'CurrentUser'))`
  const res = spawnSync(powershell(), ['-NoProfile', '-NonInteractive', '-Command', script], {
    input: b64,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
  })
  if (res.status !== 0 || !res.stdout) return null
  const out = res.stdout.trim()
  return /^[A-Za-z0-9+/=]+$/.test(out) ? out : null
}

function masterKey(): Buffer {
  const file = path.join(stateDir(), KEY_FILE)
  const cached = masterCache.get(file)
  if (cached) return cached
  let key: Buffer
  if (existsSync(file)) {
    const raw = readFileSync(file, 'utf8').trim()
    const [kind, data] = raw.split(':', 2)
    if (kind === 'dpapi' && data) {
      const plain = dpapi('Unprotect', data)
      if (!plain) throw new Error(`Cannot unlock ${file}. It was created by another Windows user or machine. Delete it and secrets.json, then save your API keys again.`)
      key = Buffer.from(plain, 'base64')
    } else if (kind === 'raw' && data) {
      key = Buffer.from(data, 'base64')
    } else {
      throw new Error(`${file} is corrupted. Delete it and secrets.json, then save your API keys again.`)
    }
    if (key.length !== 32) throw new Error(`${file} is corrupted. Delete it and secrets.json, then save your API keys again.`)
  } else {
    key = randomBytes(32)
    const wrapped = dpapi('Protect', key.toString('base64'))
    const body = wrapped ? `dpapi:${wrapped}` : `raw:${key.toString('base64')}`
    mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, `${body}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  }
  masterCache.set(file, key)
  return key
}

/** How the master key is protected on this machine, for status output. */
export function secretBackend(): 'dpapi' | 'file' | 'none' {
  const file = path.join(stateDir(), KEY_FILE)
  if (!existsSync(file)) return 'none'
  return readFileSync(file, 'utf8').startsWith('dpapi:') ? 'dpapi' : 'file'
}

function encrypt(id: string, value: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', masterKey(), iv)
  c.setAAD(Buffer.from(id, 'utf8'))
  const ct = Buffer.concat([c.update(value, 'utf8'), c.final()])
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`
}

function decrypt(id: string, blob: string): string | undefined {
  if (!blob.startsWith('v1:')) return undefined
  const buf = Buffer.from(blob.slice(3), 'base64')
  if (buf.length < 29) return undefined
  try {
    const d = createDecipheriv('aes-256-gcm', masterKey(), buf.subarray(0, 12))
    d.setAAD(Buffer.from(id, 'utf8'))
    d.setAuthTag(buf.subarray(12, 28))
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')
  } catch {
    return undefined
  }
}

function readSecrets(): SecretsFile {
  const s = readState<SecretsFile | null>(SECRETS_FILE, null)
  return s && typeof s.keys === 'object' ? s : { version: 1, keys: {} }
}

/** Every saved key, decrypted. Unreadable entries are skipped. */
export function loadSecrets(): Record<string, string> {
  const { keys } = readSecrets()
  const ids = Object.keys(keys)
  if (!ids.length) return {}
  const out: Record<string, string> = {}
  for (const id of ids) {
    const v = decrypt(id, keys[id]!)
    if (v) out[id] = v
  }
  return out
}

export function getSecret(id: string): string | undefined {
  const blob = readSecrets().keys[id]
  return blob ? decrypt(id, blob) : undefined
}

export function setSecret(id: string, value: string): void {
  const s = readSecrets()
  s.keys[id] = encrypt(id, value)
  writeState(SECRETS_FILE, s)
}

export function deleteSecret(id: string): boolean {
  const s = readSecrets()
  if (!(id in s.keys)) return false
  delete s.keys[id]
  writeState(SECRETS_FILE, s)
  return true
}
