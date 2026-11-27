import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { isEntitled, memberEmailsOf, normalizeEmail, type LicenseDoc } from "./licenses";
import type { PlanId } from "./plans";

export const TRIAL_MS = 3 * 24 * 60 * 60 * 1000;

export type AccessTier = "enterprise" | "personal" | "trial" | "none";

export interface Identity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export interface TrialInfo {
  startedAt: string | null;
  endsAt: string | null;
  active: boolean;
  /** The account has had its trial (running or finished). */
  used: boolean;
}

export interface Entitlement {
  tier: AccessTier;
  /** Computers online at once. null = unlimited. 0 = none. */
  maxActiveClients: number | null;
  /** Where paid access comes from. */
  via: { licenseKey: string; planId: PlanId; ownerEmail: string | null; own: boolean } | null;
  trial: TrialInfo;
}

export interface CustomerDoc {
  uid: string;
  email?: string | null;
  stripeCustomerId?: string | null;
  trialStartedAt?: Timestamp | null;
  trialDeviceId?: string | null;
}

export function trialInfo(c: CustomerDoc | undefined, now = Date.now()): TrialInfo {
  const start = c?.trialStartedAt?.toMillis() ?? null;
  if (start === null) return { startedAt: null, endsAt: null, active: false, used: false };
  return {
    startedAt: new Date(start).toISOString(),
    endsAt: new Date(start + TRIAL_MS).toISOString(),
    active: now < start + TRIAL_MS,
    used: true,
  };
}

/**
 * Licenses that cover this person: ones they bought (Enterprise owners are always covered)
 * and ones whose member list holds their email. Member emails only count once the email is
 * verified, so nobody can claim a team seat by signing up with someone else's address.
 */
export async function coveringLicenses(db: Firestore, id: Identity): Promise<LicenseDoc[]> {
  const email = id.email ? normalizeEmail(id.email) : null;
  const [owned, member] = await Promise.all([
    db.collection("licenses").where("uid", "==", id.uid).get(),
    email && id.emailVerified
      ? db.collection("licenses").where("memberEmails", "array-contains", email).get()
      : Promise.resolve(null),
  ]);
  const out = new Map<string, LicenseDoc>();
  for (const d of owned.docs) {
    const l = d.data() as LicenseDoc;
    if (l.tier === "enterprise" || (email && memberEmailsOf(l).includes(email))) out.set(l.key, l);
  }
  for (const d of member?.docs ?? []) out.set(d.id, d.data() as LicenseDoc);
  return [...out.values()];
}

export async function getEntitlement(db: Firestore, id: Identity, now = Date.now()): Promise<Entitlement> {
  const [licenses, cust] = await Promise.all([
    coveringLicenses(db, id),
    db.collection("customers").doc(id.uid).get(),
  ]);
  const trial = trialInfo(cust.data() as CustomerDoc | undefined, now);
  const paid = licenses.filter((l) => isEntitled(l, now));
  const pick = paid.find((l) => l.tier === "enterprise") ?? paid.find((l) => l.tier === "personal");
  if (pick) {
    return {
      tier: pick.tier,
      maxActiveClients: pick.tier === "enterprise" ? null : 1,
      via: { licenseKey: pick.key, planId: pick.planId, ownerEmail: pick.email, own: pick.uid === id.uid },
      trial,
    };
  }
  if (trial.active) return { tier: "trial", maxActiveClients: 1, via: null, trial };
  return { tier: "none", maxActiveClients: 0, via: null, trial };
}
