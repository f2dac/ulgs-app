import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";
import { siteUrl, stripe } from "@/lib/stripe";

export const runtime = "nodejs";

/** Open the Stripe customer portal: change plan, update card, cancel, download invoices. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const snap = await adminDb().collection("customers").doc(user.uid).get();
    const customer = snap.data()?.stripeCustomerId as string | undefined;
    if (!customer) throw new HttpError(404, "You have no billing history yet");
    const session = await stripe().billingPortal.sessions.create({
      customer,
      return_url: `${siteUrl(req)}/account`,
      ...(process.env.STRIPE_PORTAL_CONFIGURATION ? { configuration: process.env.STRIPE_PORTAL_CONFIGURATION } : {}),
    });
    return Response.json({ url: session.url });
  } catch (e) {
    return errorResponse(e);
  }
}
