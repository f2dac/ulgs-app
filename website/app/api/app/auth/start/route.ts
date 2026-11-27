import { startDeviceCode } from "@/lib/app-auth";
import { parseDevice } from "@/lib/desktop-api";
import { adminDb, errorResponse } from "@/lib/firebase-admin";
import { siteUrl } from "@/lib/stripe";

export const runtime = "nodejs";

/** Desktop app: begin browser sign-in. Open verifyUrl, then poll /api/app/auth/poll with pollToken. */
export async function POST(req: Request) {
  try {
    const d = await parseDevice(req);
    return Response.json(
      await startDeviceCode(adminDb(), { deviceId: d.deviceId, deviceName: d.deviceName, platform: d.platform, appVersion: d.appVersion }, siteUrl(req)),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
