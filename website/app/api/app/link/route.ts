import { decideCode, describeCode } from "@/lib/app-auth";
import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";

export const runtime = "nodejs";

/** Website: show which computer is asking to sign in. */
export async function GET(req: Request) {
  try {
    await requireUser(req);
    const code = new URL(req.url).searchParams.get("code") ?? "";
    return Response.json(await describeCode(adminDb(), code));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Website: the signed-in user approves or declines the computer. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const { code, approve } = (await req.json().catch(() => ({}))) as { code?: string; approve?: boolean };
    if (!code || typeof approve !== "boolean") throw new HttpError(400, "Send code and approve", "BAD_REQUEST");
    await decideCode(adminDb(), code, user.uid, approve);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
