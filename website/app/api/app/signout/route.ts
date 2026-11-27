import { releaseSeat } from "@/lib/app-auth";
import { appSession } from "@/lib/desktop-api";
import { adminDb, errorResponse } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Desktop app: free the seat and end this session. */
export async function POST(req: Request) {
  try {
    const s = await appSession(req);
    await releaseSeat(adminDb(), s.session.uid, s.session.deviceId, "signed-out");
    await s.ref.update({ revoked: true });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
