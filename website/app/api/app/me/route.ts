import { getEntitlement } from "@/lib/entitlement";
import { appSession } from "@/lib/desktop-api";
import { adminDb, errorResponse } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Desktop app: who is signed in and what their plan allows. Does not claim a seat. */
export async function GET(req: Request) {
  try {
    const s = await appSession(req);
    return Response.json({
      user: { email: s.identity.email, name: s.identity.name },
      entitlement: await getEntitlement(adminDb(), s.identity),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
