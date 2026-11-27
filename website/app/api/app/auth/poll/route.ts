import { pollDeviceCode } from "@/lib/app-auth";
import { adminAuth, adminDb, errorResponse, HttpError } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Desktop app: returns {status:"pending"} until the browser approves, then the session token, once. */
export async function POST(req: Request) {
  try {
    const { pollToken } = (await req.json().catch(() => ({}))) as { pollToken?: string };
    if (!pollToken?.startsWith("ulgs_p_")) throw new HttpError(400, "Send pollToken", "BAD_REQUEST");
    const r = await pollDeviceCode(adminDb(), pollToken);
    if (r.status === "pending") return Response.json(r);
    const u = await adminAuth().getUser(r.uid);
    return Response.json({
      status: "approved",
      sessionToken: r.sessionToken,
      user: { email: u.email ?? null, name: u.displayName ?? null },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
