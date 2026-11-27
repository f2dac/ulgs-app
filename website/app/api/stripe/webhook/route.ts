import type Stripe from "stripe";
import { fulfillCheckout, once, revokeForCharge, syncSubscription } from "@/lib/billing";
import { adminDb } from "@/lib/firebase-admin";
import { stripe } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) return new Response("Missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(await req.text(), signature, secret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }

  const db = adminDb();
  try {
    await once(db, event.id, async () => {
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          await fulfillCheckout(db, stripe(), event.data.object.id);
          break;
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
        case "customer.subscription.paused":
        case "customer.subscription.resumed":
          await syncSubscription(db, event.data.object);
          break;
        case "charge.refunded":
          await revokeForCharge(db, stripe(), event.data.object);
          break;
        default:
          break;
      }
    });
  } catch (e) {
    console.error("webhook failed", event.type, e);
    return new Response("Handler failed", { status: 500 });
  }
  return Response.json({ received: true });
}
