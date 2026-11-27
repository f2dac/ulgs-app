import { heartbeat } from "@/lib/app-auth";
import { appSession } from "@/lib/desktop-api";
import { adminDb, errorResponse } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Desktop app: every heartbeatSeconds. Returns a fresh lease, or 409 SEAT_TAKEN / 403 when access ended. */
export async function POST(req: Request) {
  try {
    const s = await appSession(req);
    const r = await heartbeat(adminDb(), s.identity, s.session.deviceId);
    await s.ref.update({ lastUsedAt: new Date() });
    return Response.json(r);
  } catch (e) {
    return errorResponse(e);
  }
}
