// Account state for the desktop app. The server holds the AccountClient so the UI (renderer) never
// sees the session token. The UI polls GET /api/account and drives sign-in, take-over and sign-out.
import {
  NEEDS_PLAN_CODES,
  SIGNED_OUT_CODES,
  createAccountClient,
  plansUrl,
  siteUrl,
  type AccountUser,
  type Entitlement,
  type Failure,
  type Seat,
  type SeatResult,
} from '@llmgw/core'

export type AccountPhase = 'loading' | 'signed-out' | 'signing-in' | 'seat-in-use' | 'needs-plan' | 'active' | 'error'

export interface AccountView {
  phase: AccountPhase
  user?: AccountUser
  entitlement?: Entitlement
  /** Code and message of the last failure (SEAT_IN_USE, TRIAL_ENDED, SEAT_TAKEN…). */
  code?: string
  message?: string
  seats?: Seat[]
  /** While signing in: the code to match in the browser and the page to open. */
  userCode?: string
  verifyUrl?: string
  /** Active on a lease kept from before the network dropped. */
  offline?: boolean
  siteUrl: string
  plansUrl: string
}

let lazyClient: ReturnType<typeof createAccountClient> | undefined
/** Created on first use so LLMGW_HOME and ULGS_SITE_URL set before then are honored. */
const acct = () => (lazyClient ??= createAccountClient())
let view: Omit<AccountView, 'siteUrl' | 'plansUrl'> = { phase: 'loading' }
let started: Promise<void> | undefined
let signInAbort: AbortController | undefined

const snapshot = (): AccountView => ({ ...view, siteUrl: siteUrl(), plansUrl: plansUrl() })

async function failed(f: Failure): Promise<void> {
  const { user, entitlement } = await acct().cached()
  const base = { code: f.code, message: f.message, user, entitlement }
  if (SIGNED_OUT_CODES.has(f.code) || f.code === 'SEAT_TAKEN') view = { ...base, phase: 'signed-out', user: undefined }
  else if (f.code === 'SEAT_IN_USE') view = { ...base, phase: 'seat-in-use', seats: f.seats }
  else if (NEEDS_PLAN_CODES.has(f.code)) view = { ...base, phase: 'needs-plan' }
  else view = { ...base, phase: 'error' }
}

async function seated(r: SeatResult): Promise<void> {
  if (!r.ok) {
    // Offline: keep working on the last lease until it runs out.
    if (r.code === 'OFFLINE' && (await acct().hasValidLease())) {
      const { user, entitlement } = await acct().cached()
      view = { phase: 'active', user, entitlement, offline: true, message: r.message }
      return
    }
    return failed(r)
  }
  const { user } = await acct().cached()
  view = { phase: 'active', user, entitlement: r.entitlement }
  acct().startHeartbeat(
    r.heartbeatSeconds,
    (lost) => void failed(lost),
    (entitlement) => {
      if (view.phase === 'active') view = { ...view, entitlement, offline: false }
    },
  )
}

async function activate(takeOver = false): Promise<void> {
  await seated(await acct().activate({ takeOver }))
}

/** First look: signed in already → claim the seat, else show the Sign in screen. */
function init(): Promise<void> {
  started ??= (async () => {
    if (await acct().isSignedIn()) await activate()
    else view = { phase: 'signed-out' }
  })().catch((e) => {
    view = { phase: 'error', code: 'ERROR', message: (e as Error).message }
  })
  return started
}

export async function getAccount(): Promise<AccountView> {
  await init()
  return snapshot()
}

/** Whether switching is allowed right now. */
export function seatActive(): boolean {
  return view.phase === 'active'
}

/**
 * Start browser sign-in. Resolves as soon as the code is known, so the UI can show it and open
 * verifyUrl with shell.openExternal. Polling continues in the background.
 */
export async function startSignIn(): Promise<AccountView> {
  await init()
  // Still holding a session (the seat was taken by another computer): claiming the seat again is enough.
  if (await acct().isSignedIn()) return activateAccount(false)
  signInAbort?.abort()
  const abort = (signInAbort = new AbortController())
  let codeShown!: () => void
  const shown = new Promise<void>((r) => (codeShown = r))
  const done = acct()
    .signIn({
      signal: abort.signal,
      // The renderer opens the page with shell.openExternal; the server only hands over the URL.
      openUrl: () => {},
      onCode: (userCode, verifyUrl) => {
        view = { phase: 'signing-in', userCode, verifyUrl }
        codeShown()
      },
    })
    .then(async (r) => {
      if (abort.signal.aborted) return
      if (r.ok) await activate()
      else await failed(r)
    })
    .catch((e) => void failed({ ok: false, status: 0, code: 'ERROR', message: (e as Error).message }))
    .finally(() => codeShown())
  await Promise.race([shown, done])
  return snapshot()
}

export function cancelSignIn(): AccountView {
  signInAbort?.abort()
  signInAbort = undefined
  view = { phase: 'signed-out' }
  return snapshot()
}

export async function activateAccount(takeOver: boolean): Promise<AccountView> {
  await init()
  await activate(takeOver)
  return snapshot()
}

export async function signOutAccount(): Promise<AccountView> {
  signInAbort?.abort()
  await acct().signOut()
  view = { phase: 'signed-out' }
  return snapshot()
}
