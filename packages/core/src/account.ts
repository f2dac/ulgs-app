/**
 * Account client for the ULGS desktop app and CLI. Replaces the old license-key client.
 *
 * The app signs in through the browser (device code), keeps an app session token in
 * <stateDir>/account.json, and holds a seat with a heartbeat. The plan comes from the account:
 * new accounts get a 3-day trial on first sign-in, Personal allows 1 computer online,
 * Enterprise (owner or a member email added by the owner) allows unlimited.
 * Server side: website/app/docs/app-api.
 *
 *   const acct = new AccountClient({ baseUrl: 'https://ulgs.example.com', stateDir: llmgwDir(), appVersion })
 *   if (!(await acct.isSignedIn())) {
 *     await acct.signIn({ openUrl: (url) => shell.openExternal(url), onCode: (code) => show(code) })
 *   }
 *   let r = await acct.activate()
 *   if (!r.ok && r.code === 'SEAT_IN_USE') { ask the user, then r = await acct.activate({ takeOver: true }) }
 *   if (!r.ok && (r.code === 'TRIAL_ENDED' || r.code === 'NO_PLAN' || r.code === 'TRIAL_USED_ON_DEVICE')) { show plans }
 *   acct.startHeartbeat(r.heartbeatSeconds, (lost) => { lock the app and show lost.message })
 *   Sign out: await acct.signOut()
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { hostname, platform } from 'node:os'
import { join } from 'node:path'

export type AccessTier = 'enterprise' | 'personal' | 'trial' | 'none'

export interface Entitlement {
  tier: AccessTier
  /** Computers online at once. null = unlimited. */
  maxActiveClients: number | null
  via: { planId: string; ownerEmail: string | null; own: boolean } | null
  trial: { startedAt: string | null; endsAt: string | null; active: boolean; used: boolean }
}

export interface Seat {
  deviceId: string
  name: string
  platform: string
  lastSeen: string
}

export interface AccountUser {
  email: string | null
  name: string | null
}

export type Failure = {
  ok: false
  status: number
  /**
   * OFFLINE, NO_SESSION, SESSION_ENDED (sign in again), SEAT_IN_USE (activate: retry with takeOver),
   * SEAT_TAKEN (heartbeat: another computer took over or the seat was released on the website),
   * NO_PLAN, TRIAL_ENDED, TRIAL_USED_ON_DEVICE (needs a plan), DENIED, CODE_EXPIRED (sign-in).
   */
  code: string
  message: string
  seats?: Seat[]
}

export type SeatResult =
  | {
      ok: true
      entitlement: Entitlement
      leaseToken: string
      leaseExpiresAt: string
      heartbeatSeconds: number
      trialStarted?: boolean
    }
  | Failure

interface State {
  deviceId: string
  sessionToken?: string
  user?: AccountUser
  entitlement?: Entitlement
  leaseToken?: string
  leaseExpiresAt?: string
}

export interface AccountClientOptions {
  baseUrl: string
  /** Folder for account.json (the app's ~/.llmgw). */
  stateDir: string
  appVersion?: string
  deviceName?: string
  fetch?: typeof fetch
}

/** Codes after which the app must sign in again. */
export const SIGNED_OUT_CODES = new Set(['NO_SESSION', 'SESSION_ENDED'])
/** Codes after which the account needs a plan. */
export const NEEDS_PLAN_CODES = new Set(['NO_PLAN', 'TRIAL_ENDED', 'TRIAL_USED_ON_DEVICE'])

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class AccountClient {
  private state: State | undefined
  private timer: ReturnType<typeof setInterval> | undefined
  private readonly f: typeof fetch

  constructor(private readonly opts: AccountClientOptions) {
    this.f = opts.fetch ?? fetch
  }

  private get file() {
    return join(this.opts.stateDir, 'account.json')
  }

  private async load(): Promise<State> {
    if (this.state) return this.state
    try {
      this.state = JSON.parse(await readFile(this.file, 'utf8')) as State
    } catch {
      // Keep the device id from the old license.json so the computer stays the same seat.
      let deviceId = `dev-${randomUUID()}`
      try {
        const old = JSON.parse(await readFile(join(this.opts.stateDir, 'license.json'), 'utf8')) as { deviceId?: string }
        if (old.deviceId) deviceId = old.deviceId
      } catch {}
      this.state = { deviceId }
      await this.save()
    }
    return this.state
  }

  private async save() {
    await mkdir(this.opts.stateDir, { recursive: true })
    await writeFile(this.file, JSON.stringify(this.state, null, 2), { mode: 0o600 })
  }

  private async device() {
    const s = await this.load()
    return {
      deviceId: s.deviceId,
      deviceName: this.opts.deviceName ?? hostname(),
      platform: platform(),
      appVersion: this.opts.appVersion ?? 'unknown',
    }
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    auth = true,
  ): Promise<{ ok: true; data: Record<string, any> } | Failure> {
    const s = await this.load()
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (auth) {
      if (!s.sessionToken) return { ok: false, status: 401, code: 'NO_SESSION', message: 'Sign in to ULGS first' }
      headers.authorization = `Bearer ${s.sessionToken}`
    }
    let res: Response
    try {
      res = await this.f(new URL(path, this.opts.baseUrl), {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      })
    } catch (e) {
      return { ok: false, status: 0, code: 'OFFLINE', message: e instanceof Error ? e.message : 'Network error' }
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>
    if (!res.ok) {
      const fail: Failure = { ok: false, status: res.status, code: data.code ?? 'ERROR', message: data.error ?? res.statusText, seats: data.seats }
      if (SIGNED_OUT_CODES.has(fail.code)) await this.forget()
      return fail
    }
    return { ok: true, data }
  }

  private async forget() {
    const s = await this.load()
    this.stopHeartbeat()
    s.sessionToken = undefined
    s.user = undefined
    s.entitlement = undefined
    s.leaseToken = undefined
    s.leaseExpiresAt = undefined
    await this.save()
  }

  /**
   * Browser sign-in. Opens the website, where the user signs in and approves this computer,
   * then polls until approved. Resolves with the user, or a Failure (DENIED, CODE_EXPIRED, OFFLINE…).
   */
  async signIn(opts: {
    openUrl: (url: string) => void | Promise<void>
    /** Show this code so the user can match it in the browser. */
    onCode?: (userCode: string, verifyUrl: string) => void
    signal?: AbortSignal
  }): Promise<{ ok: true; user: AccountUser } | Failure> {
    const start = await this.request('POST', '/api/app/auth/start', await this.device(), false)
    if (!start.ok) return start
    const { userCode, verifyUrl, pollToken, interval, expiresIn } = start.data as {
      userCode: string
      verifyUrl: string
      pollToken: string
      interval: number
      expiresIn: number
    }
    opts.onCode?.(userCode, verifyUrl)
    await opts.openUrl(verifyUrl)
    const deadline = Date.now() + expiresIn * 1000
    while (Date.now() < deadline) {
      if (opts.signal?.aborted) return { ok: false, status: 0, code: 'CANCELED', message: 'Sign-in canceled' }
      await sleep(Math.max(1, interval) * 1000)
      const r = await this.request('POST', '/api/app/auth/poll', { pollToken }, false)
      if (!r.ok) {
        if (r.code === 'OFFLINE') continue
        return r
      }
      if (r.data.status === 'approved') {
        const s = await this.load()
        s.sessionToken = r.data.sessionToken
        s.user = r.data.user
        await this.save()
        return { ok: true, user: r.data.user }
      }
    }
    return { ok: false, status: 410, code: 'CODE_EXPIRED', message: 'The sign-in code expired' }
  }

  private async keepLease(data: Record<string, any>): Promise<SeatResult> {
    const s = await this.load()
    s.leaseToken = data.lease.token
    s.leaseExpiresAt = data.lease.expiresAt
    s.entitlement = data.entitlement
    if (data.user) s.user = data.user
    await this.save()
    return {
      ok: true,
      entitlement: data.entitlement,
      leaseToken: data.lease.token,
      leaseExpiresAt: data.lease.expiresAt,
      heartbeatSeconds: data.heartbeatSeconds ?? 300,
      trialStarted: data.trialStarted,
    }
  }

  /** Claim a seat for this computer. The first call on a new account starts its 3-day trial. */
  async activate(opts: { takeOver?: boolean } = {}): Promise<SeatResult> {
    const r = await this.request('POST', '/api/app/activate', { ...(await this.device()), takeOver: opts.takeOver ?? false })
    return r.ok ? this.keepLease(r.data) : r
  }

  async heartbeat(): Promise<SeatResult> {
    const r = await this.request('POST', '/api/app/heartbeat', {})
    return r.ok ? this.keepLease(r.data) : r
  }

  /** Heartbeat on the server's schedule. `onLost` fires when access ends (seat taken, signed out, plan gone). */
  startHeartbeat(seconds: number, onLost: (f: Failure) => void, onUpdate?: (e: Entitlement) => void) {
    this.stopHeartbeat()
    this.timer = setInterval(async () => {
      const r = await this.heartbeat()
      if (r.ok) onUpdate?.(r.entitlement)
      else if (r.code !== 'OFFLINE') {
        this.stopHeartbeat()
        onLost(r)
      }
    }, Math.max(30, seconds) * 1000)
    this.timer.unref?.()
  }

  stopHeartbeat() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  /** Who is signed in and what the plan allows, without claiming a seat. */
  async me(): Promise<{ ok: true; user: AccountUser; entitlement: Entitlement } | Failure> {
    const r = await this.request('GET', '/api/app/me')
    return r.ok ? { ok: true, user: r.data.user, entitlement: r.data.entitlement } : r
  }

  /** Free the seat and end this computer's session. */
  async signOut(): Promise<void> {
    this.stopHeartbeat()
    const s = await this.load()
    if (s.sessionToken) await this.request('POST', '/api/app/signout', {})
    await this.forget()
  }

  async isSignedIn(): Promise<boolean> {
    return Boolean((await this.load()).sessionToken)
  }

  /** Last known user and plan, for showing state before the network answers. */
  async cached(): Promise<{ user?: AccountUser; entitlement?: Entitlement; deviceId: string }> {
    const s = await this.load()
    return { user: s.user, entitlement: s.entitlement, deviceId: s.deviceId }
  }

  /** Whether the last lease is still valid, for brief offline use. */
  async hasValidLease(now = Date.now()): Promise<boolean> {
    const s = await this.load()
    return Boolean(s.sessionToken && s.leaseExpiresAt && Date.parse(s.leaseExpiresAt) > now)
  }
}
