import { z } from "zod";
import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";
import { PLANS, PLAN_IDS, priceIdFor } from "@/lib/plans";
import { siteUrl, stripe } from "@/lib/stripe";
import { getOrCreateCustomer } from "@/lib/customers";

export const runtime = "nodejs";

const Body = z.object({
  items: z
    .array(z.object({ planId: z.enum(PLAN_IDS as [string, ...string[]]), quantity: z.number().int().min(1).max(10) }))
    .min(1)
    .max(3),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Your cart is not valid");
    const items = parsed.data.items.map((i) => ({ plan: PLANS[i.planId as keyof typeof PLANS], quantity: i.quantity }));

    const subs = items.filter((i) => i.plan.cadence !== "once");
    if (subs.length > 1) throw new HttpError(400, "Choose either monthly or yearly Enterprise, not both");
    for (const i of items) {
      if (!i.plan.allowQuantity && i.quantity !== 1) throw new HttpError(400, `${i.plan.name} is one per checkout`);
    }

    const customer = await getOrCreateCustomer(adminDb(), stripe(), user.uid, user.email ?? null);
    const base = siteUrl(req);
    const session = await stripe().checkout.sessions.create({
      mode: subs.length ? "subscription" : "payment",
      customer,
      client_reference_id: user.uid,
      metadata: { uid: user.uid, app: "ulgs" },
      line_items: items.map((i) => ({ price: priceIdFor(i.plan.id), quantity: i.quantity })),
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      customer_update: { address: "auto", name: "auto" },
      ...(subs.length
        ? { subscription_data: { metadata: { uid: user.uid, app: "ulgs" } } }
        : { invoice_creation: { enabled: true }, payment_intent_data: { metadata: { uid: user.uid, app: "ulgs" } } }),
      success_url: `${base}/account?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/cart?checkout=canceled`,
    });
    return Response.json({ url: session.url });
  } catch (e) {
    return errorResponse(e);
  }
}
