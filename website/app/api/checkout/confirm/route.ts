import { fulfillCheckout } from "@/lib/billing";
import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";
import { stripe } from "@/lib/stripe";

export const runtime = "nodejs";

/**
 * Called by the account page right after Checkout redirects back, so the buyer sees the
 * license immediately even if the webhook is still on its way. Same code path as the webhook.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const { sessionId } = (await req.json().catch(() => ({}))) as { sessionId?: string };
    if (!sessionId?.startsWith("cs_")) throw new HttpError(400, "Missing checkout session");
    const s = await stripe().checkout.sessions.retrieve(sessionId);
    if ((s.client_reference_id ?? s.metadata?.uid) !== user.uid) throw new HttpError(403, "Not your checkout");
    const keys = await fulfillCheckout(adminDb(), stripe(), sessionId);
    return Response.json({ keys });
  } catch (e) {
    return errorResponse(e);
  }
}
