import { activate } from "@/lib/app-auth";
import { appSession, parseDevice } from "@/lib/desktop-api";
import { adminDb, errorResponse, HttpError } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Desktop app: claim a seat for this computer. Personal and trial accounts get 1 online; send takeOver to move it. */
export async function POST(req: Request) {
  try {
    const s = await appSession(req);
    const d = await parseDevice(req);
    if (d.deviceId !== s.session.deviceId) throw new HttpError(403, "This session belongs to another computer", "WRONG_DEVICE");
    const r = await activate(adminDb(), s.identity, d, d.takeOver);
    await s.ref.update({ lastUsedAt: new Date() });
    return Response.json({ ...r, user: { email: s.identity.email, name: s.identity.name } });
  } catch (e) {
    return errorResponse(e);
  }
}
