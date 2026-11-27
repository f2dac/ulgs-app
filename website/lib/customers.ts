import type { Firestore } from "firebase-admin/firestore";
import type Stripe from "stripe";

/** One Stripe customer per Firebase user, remembered in customers/{uid}. */
export async function getOrCreateCustomer(db: Firestore, stripe: Stripe, uid: string, email: string | null): Promise<string> {
  const ref = db.collection("customers").doc(uid);
  const snap = await ref.get();
  const existing = snap.data()?.stripeCustomerId as string | undefined;
  if (existing) return existing;
  const customer = await stripe.customers.create(
    { email: email ?? undefined, metadata: { uid, app: "ulgs" } },
    { idempotencyKey: `ulgs-customer-${uid}` },
  );
  await ref.set({ uid, email, stripeCustomerId: customer.id }, { merge: true });
  return customer.id;
}
