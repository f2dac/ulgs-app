import { Timestamp, type Firestore } from "firebase-admin/firestore";
import type Stripe from "stripe";
import { createLicense, memberEmailsOf, normalizeEmail, type LicenseDoc, type LicenseStatus } from "./licenses";
import { PLANS, planForPriceId } from "./plans";

/** Current period end lives on subscription items in recent Stripe API versions. */
export function periodEnd(sub: Stripe.Subscription): Date | null {
  const s = sub as Stripe.Subscription & { current_period_end?: number };
  const ts = sub.items?.data?.[0]?.current_period_end ?? s.current_period_end;
  return ts ? new Date(ts * 1000) : null;
}

function subStatus(sub: Stripe.Subscription): LicenseStatus {
  switch (sub.status) {
    case "active":
    case "trialing":
    case "past_due":
    case "canceled":
    case "unpaid":
    case "incomplete":
      return sub.status as LicenseStatus;
    case "incomplete_expired":
      return "canceled";
    case "paused":
      return "unpaid";
    default:
      return "incomplete";
  }
}

/**
 * Run a webhook handler at most once per Stripe event id. Stripe retries deliveries,
 * so the marker doc makes license creation idempotent.
 */
export async function once(db: Firestore, eventId: string, fn: () => Promise<void>): Promise<boolean> {
  const marker = db.collection("stripe_events").doc(eventId);
  try {
    await marker.create({ state: "processing", at: Timestamp.now() });
  } catch (e) {
    if ((e as { code?: number }).code === 6) {
      const prev = (await marker.get()).data();
      if (prev?.state === "done") return false;
      // A previous attempt failed half-way: fall through and retry.
    } else throw e;
  }
  try {
    await fn();
    await marker.set({ state: "done", at: Timestamp.now() });
    return true;
  } catch (e) {
    await marker.set({ state: "failed", at: Timestamp.now(), error: String(e) });
    throw e;
  }
}

/** Issue licenses for a paid Checkout Session. Safe to call twice for the same session. */
export async function fulfillCheckout(db: Firestore, stripe: Stripe, sessionId: string): Promise<string[]> {
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items.data.price", "subscription"],
  });
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") return [];
  const uid = session.client_reference_id ?? session.metadata?.uid;
  if (!uid) throw new Error(`Checkout session ${session.id} has no uid`);

  const already = await db.collection("licenses").where("stripeSessionId", "==", session.id).get();
  if (!already.empty) return already.docs.map((d) => d.id);

  const email = session.customer_details?.email ?? session.customer_email ?? null;
  const customerId = typeof session.customer === "string" ? session.customer : (session.customer?.id ?? null);
  const sub = session.subscription && typeof session.subscription !== "string" ? session.subscription : null;
  const keys: string[] = [];

  for (const item of session.line_items?.data ?? []) {
    const priceId = typeof item.price === "string" ? item.price : item.price?.id;
    const plan = priceId ? planForPriceId(priceId) : undefined;
    if (!plan) continue;
    if (plan.tier === "personal") {
      // The first copy covers the buyer unless they already hold one; extras wait to be assigned to friends.
      let assignSelf = Boolean(email) && !(await holdsPersonal(db, uid, email!));
      for (let i = 0; i < (item.quantity ?? 1); i++) {
        const memberEmails = assignSelf ? [email!] : [];
        assignSelf = false;
        keys.push(
          await createLicense(db, {
            uid,
            email,
            memberEmails,
            tier: "personal",
            planId: plan.id,
            maxActiveClients: PLANS.personal.maxActiveClients,
            status: "active",
            stripeCustomerId: customerId,
            stripeSessionId: session.id,
          }),
        );
      }
    } else {
      keys.push(
        await createLicense(db, {
          uid,
          email,
          tier: "enterprise",
          planId: plan.id,
          maxActiveClients: null,
          status: sub ? subStatus(sub) : "active",
          stripeCustomerId: customerId,
          stripeSessionId: session.id,
          stripeSubscriptionId: sub?.id ?? null,
          currentPeriodEnd: sub ? periodEnd(sub) : null,
          cancelAtPeriodEnd: sub?.cancel_at_period_end ?? false,
        }),
      );
    }
  }
  return keys;
}

/** Mirror a subscription's state onto its license. */
export async function syncSubscription(db: Firestore, sub: Stripe.Subscription): Promise<number> {
  const snap = await db.collection("licenses").where("stripeSubscriptionId", "==", sub.id).get();
  const priceId = sub.items?.data?.[0]?.price?.id;
  const plan = priceId ? planForPriceId(priceId) : undefined;
  const end = periodEnd(sub);
  await Promise.all(
    snap.docs.map((d) =>
      d.ref.update({
        status: subStatus(sub),
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        currentPeriodEnd: end ? Timestamp.fromDate(end) : null,
        ...(plan ? { planId: plan.id } : {}),
      }),
    ),
  );
  return snap.size;
}

/** A refunded one-time purchase revokes the licenses it created. */
export async function revokeForCharge(db: Firestore, stripe: Stripe, charge: Stripe.Charge): Promise<number> {
  if (!charge.refunded || !charge.payment_intent) return 0;
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent.id;
  const sessions = await stripe.checkout.sessions.list({ payment_intent: pi, limit: 1 });
  const session = sessions.data[0];
  if (!session) return 0;
  const snap = await db.collection("licenses").where("stripeSessionId", "==", session.id).get();
  await Promise.all(snap.docs.map((d) => d.ref.update({ status: "refunded" })));
  return snap.size;
}

async function holdsPersonal(db: Firestore, uid: string, email: string): Promise<boolean> {
  const snap = await db.collection("licenses").where("uid", "==", uid).get();
  const e = normalizeEmail(email);
  return snap.docs.some((d) => {
    const l = d.data() as LicenseDoc;
    return l.tier === "personal" && l.status === "active" && memberEmailsOf(l).includes(e);
  });
}
