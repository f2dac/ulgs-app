import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { LicenseTier, PlanId } from "./plans";

/** Subscriptions keep working this long after a missed renewal before the app locks. */
export const GRACE_MS = 3 * 24 * 60 * 60 * 1000;
/** Most member emails one Enterprise license can hold. */
export const MAX_MEMBERS = 500;

export type LicenseStatus = "active" | "trialing" | "past_due" | "canceled" | "unpaid" | "incomplete" | "refunded";

/**
 * A purchase. The buyer (uid) owns it. `memberEmails` says who it covers:
 * a Personal license covers at most one email (the buyer's by default, or a friend's),
 * an Enterprise license covers its owner plus every member email.
 */
export interface LicenseDoc {
  key: string;
  uid: string;
  email: string | null;
  tier: LicenseTier;
  planId: PlanId;
  status: LicenseStatus;
  maxActiveClients: number | null;
  memberEmails?: string[];
  stripeCustomerId: string | null;
  stripeSessionId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: Timestamp | null;
  cancelAtPeriodEnd: boolean;
  createdAt: Timestamp | FieldValue;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function randomCode(n: number): string {
  return Array.from(randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** Internal id of a purchase. Users never type it. */
export function generateLicenseKey(): string {
  const c = randomCode(20);
  return `ULGS-${c.slice(0, 5)}-${c.slice(5, 10)}-${c.slice(10, 15)}-${c.slice(15, 20)}`;
}

export function normalizeEmail(e: string): string {
  return e.trim().toLowerCase();
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a license is paid up right now. */
export function isEntitled(lic: Pick<LicenseDoc, "tier" | "status" | "currentPeriodEnd">, now = Date.now()): boolean {
  if (lic.tier === "personal") return lic.status === "active";
  if (lic.status === "active" || lic.status === "trialing") return true;
  if (lic.status === "past_due" && lic.currentPeriodEnd) {
    return lic.currentPeriodEnd.toMillis() + GRACE_MS > now;
  }
  return false;
}

export interface CreateLicenseInput {
  uid: string;
  email: string | null;
  tier: LicenseTier;
  planId: PlanId;
  maxActiveClients: number | null;
  status: LicenseStatus;
  memberEmails?: string[];
  stripeCustomerId: string | null;
  stripeSessionId: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
}

export async function createLicense(db: Firestore, input: CreateLicenseInput): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const key = generateLicenseKey();
    const ref = db.collection("licenses").doc(key);
    try {
      await ref.create({
        key,
        uid: input.uid,
        email: input.email,
        tier: input.tier,
        planId: input.planId,
        status: input.status,
        maxActiveClients: input.maxActiveClients,
        memberEmails: (input.memberEmails ?? []).map(normalizeEmail),
        stripeCustomerId: input.stripeCustomerId,
        stripeSessionId: input.stripeSessionId,
        stripeSubscriptionId: input.stripeSubscriptionId ?? null,
        currentPeriodEnd: input.currentPeriodEnd ? Timestamp.fromDate(input.currentPeriodEnd) : null,
        cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
        createdAt: FieldValue.serverTimestamp(),
      });
      return key;
    } catch (e) {
      if ((e as { code?: number }).code === 6) continue; // ALREADY_EXISTS: astronomically unlikely, retry
      throw e;
    }
  }
  throw new Error("Could not allocate a license id");
}

/** What the account page shows the owner of a license. */
export function serializeOwnedLicense(lic: LicenseDoc, now = Date.now()) {
  return {
    key: lic.key,
    tier: lic.tier,
    planId: lic.planId,
    status: lic.status,
    entitled: isEntitled(lic, now),
    memberEmails: memberEmailsOf(lic),
    cancelAtPeriodEnd: lic.cancelAtPeriodEnd,
    currentPeriodEnd: lic.currentPeriodEnd ? lic.currentPeriodEnd.toDate().toISOString() : null,
    createdAt: lic.createdAt instanceof Timestamp ? lic.createdAt.toDate().toISOString() : null,
    hasSubscription: Boolean(lic.stripeSubscriptionId),
  };
}

/** Licenses issued before member emails existed cover their buyer. */
export function memberEmailsOf(lic: LicenseDoc): string[] {
  if (lic.memberEmails) return lic.memberEmails;
  return lic.tier === "personal" && lic.email ? [normalizeEmail(lic.email)] : [];
}
