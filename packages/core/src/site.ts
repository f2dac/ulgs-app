import { AccountClient } from './account.ts'
import { stateDir } from './paths.ts'

export const APP_VERSION = '2.1.0'

/** The ULGS website the app signs in against. ULGS_SITE_URL overrides it (e.g. http://localhost:3001 for local dev). */
export function siteUrl(): string {
  return (process.env.ULGS_SITE_URL || 'https://ulgs-web.vercel.app').replace(/\/+$/, '')
}

/** Pricing section on the website, shown when the account needs a plan. */
export function plansUrl(): string {
  return `${siteUrl()}/#pricing`
}

/** Account client stored in the llmgw state folder (~/.llmgw, or LLMGW_HOME). */
export function createAccountClient(appVersion = APP_VERSION): AccountClient {
  return new AccountClient({ baseUrl: siteUrl(), stateDir: stateDir(), appVersion })
}
