import { releaseSeat, revokeSessions } from "@/lib/app-auth";
import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Sign a computer out from the account page: frees its seat and ends its app session. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const { deviceId } = (await req.json().catch(() => ({}))) as { deviceId?: string };
    if (!deviceId) throw new HttpError(400, "Missing device");
    await releaseSeat(adminDb(), user.uid, deviceId, "released-from-account");
    await revokeSessions(adminDb(), user.uid, deviceId);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
